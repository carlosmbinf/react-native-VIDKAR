import { getMeteorHttpOriginUrl } from "../../services/appUrls";

// Las fotos de toDus exigen el token del usuario, asi que las sirve el servidor de
// VIDKAR en /todus/avatar/<avatarKey>. `picUrl` crudo nunca se usa en la app.
export function avatarUri(contact) {
  const key = contact?.avatarKey;
  if (!key) return undefined;
  const origin = getMeteorHttpOriginUrl();
  return origin ? `${origin}/todus/avatar/${key}` : undefined;
}
