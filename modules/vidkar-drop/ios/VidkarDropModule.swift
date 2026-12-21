import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

// Zona para soltar archivos de otras apps (Fotos, Archivos, Safari...) dentro de VIDKAR.
// Los archivos se copian al cache de la app y se entregan como { uri, name, mimeType, size }.
public final class VidkarDropModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VidkarDrop")

    View(VidkarDropView.self) {
      Events("onDragStateChange", "onFilesDropped", "onDropError")

      Prop("enabled") { (view: VidkarDropView, enabled: Bool?) in
        view.dropEnabled = enabled ?? true
      }
    }
  }
}

public final class VidkarDropView: ExpoView, UIDropInteractionDelegate {
  let onDragStateChange = EventDispatcher()
  let onFilesDropped = EventDispatcher()
  let onDropError = EventDispatcher()
  var dropEnabled = true

  // Tipos preferidos para que toDus (y el resto de clientes) los reconozca: JPEG antes que HEIC.
  private static let preferred: [String] = [
    "public.jpeg", "public.png", "com.compuserve.gif", "public.mpeg-4", "com.apple.quicktime-movie",
    "public.mp3", "public.mpeg-4-audio", "com.adobe.pdf",
  ]

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIDropInteraction(delegate: self))
  }

  // iOS 26 añade a cada UIScrollView un "scroll edge effect" (desenfoque de bordes). Con la lista
  // invertida del chat y el puntero de Mac/iPad aparecía como un desenfoque de todo el chat por
  // debajo de la cabecera y el compositor (que ya llevan su propio cristal): se oculta.
  public override func layoutSubviews() {
    super.layoutSubviews()
    hideScrollEdgeEffects(in: self)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
      guard let self else { return }
      self.hideScrollEdgeEffects(in: self)
    }
  }

  private func hideScrollEdgeEffects(in view: UIView) {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *), let scroll = view as? UIScrollView {
      scroll.topEdgeEffect.isHidden = true
      scroll.bottomEdgeEffect.isHidden = true
      scroll.leftEdgeEffect.isHidden = true
      scroll.rightEdgeEffect.isHidden = true
    }
    #endif
    for sub in view.subviews {
      hideScrollEdgeEffects(in: sub)
    }
  }

  // MARK: UIDropInteractionDelegate

  public func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    dropEnabled && session.hasItemsConforming(toTypeIdentifiers: [UTType.item.identifier])
  }

  public func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnter session: UIDropSession) {
    onDragStateChange(["active": true])
  }

  public func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    UIDropProposal(operation: dropEnabled ? .copy : .cancel)
  }

  public func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) {
    onDragStateChange(["active": false])
  }

  public func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) {
    onDragStateChange(["active": false])
  }

  public func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    let providers = session.items.map { $0.itemProvider }
    let group = DispatchGroup()
    let lock = NSLock()
    var files: [[String: Any]] = []
    var failures = 0
    let root = FileManager.default.temporaryDirectory
      .appendingPathComponent("vidkar-drops", isDirectory: true)
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)

    for (index, provider) in providers.prefix(10).enumerated() {
      group.enter()
      load(provider: provider, into: root, index: index) { file in
        lock.lock()
        if let file { files.append(file) } else { failures += 1 }
        lock.unlock()
        group.leave()
      }
    }

    group.notify(queue: .main) { [weak self] in
      guard let self else { return }
      self.onDragStateChange(["active": false])
      if files.isEmpty {
        self.onDropError(["message": failures > 0 ? "No se pudo leer el archivo soltado" : "No hay archivos para enviar"])
      } else {
        self.onFilesDropped(["files": files])
      }
    }
  }

  // MARK: carga

  private func load(provider: NSItemProvider, into root: URL, index: Int, done: @escaping ([String: Any]?) -> Void) {
    let types = provider.registeredTypeIdentifiers
    let chosen =
      Self.preferred.first(where: { types.contains($0) })
      ?? types.first(where: { UTType($0)?.conforms(to: .data) == true && UTType($0)?.conforms(to: .heic) != true })
      ?? types.first(where: { UTType($0)?.conforms(to: .heic) == true })

    guard let typeId = chosen else { return done(nil) }
    let utType = UTType(typeId)

    // HEIC/HEIF: se convierte a JPEG (lo abren todos los clientes de toDus).
    if utType?.conforms(to: .heic) == true || typeId == "public.heif", provider.canLoadObject(ofClass: UIImage.self) {
      _ = provider.loadObject(ofClass: UIImage.self) { object, _ in
        guard let image = object as? UIImage, let data = image.jpegData(compressionQuality: 0.9) else { return done(nil) }
        let name = Self.safeName(provider.suggestedName ?? "foto_\(index + 1)") + ".jpg"
        let target = root.appendingPathComponent("\(index)-\(name)")
        do {
          try data.write(to: target)
          done(Self.describe(target, name: name, mime: "image/jpeg"))
        } catch {
          done(nil)
        }
      }
      return
    }

    provider.loadFileRepresentation(forTypeIdentifier: typeId) { url, _ in
      guard let url else { return done(nil) }
      // `url` es temporal y se borra al volver de este bloque: se copia ya.
      let ext = url.pathExtension.isEmpty ? (utType?.preferredFilenameExtension ?? "") : url.pathExtension
      var base = Self.safeName(provider.suggestedName ?? url.deletingPathExtension().lastPathComponent)
      if base.isEmpty { base = "archivo_\(index + 1)" }
      let name = ext.isEmpty ? base : "\(base).\(ext)"
      let target = root.appendingPathComponent("\(index)-\(name)")
      do {
        try FileManager.default.copyItem(at: url, to: target)
        done(Self.describe(target, name: name, mime: utType?.preferredMIMEType))
      } catch {
        done(nil)
      }
    }
  }

  private static func describe(_ url: URL, name: String, mime: String?) -> [String: Any] {
    let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
    return ["uri": url.absoluteString, "name": name, "mimeType": mime ?? "application/octet-stream", "size": size]
  }

  private static func safeName(_ raw: String) -> String {
    let bad = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)
    let cleaned = raw.components(separatedBy: bad).joined(separator: "_").trimmingCharacters(in: .whitespaces)
    return String(cleaned.prefix(100))
  }
}
