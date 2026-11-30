/* global __dirname */

const fs = require("fs");
const path = require("path");

const androidGradleFile = path.join(
  __dirname,
  "..",
  "node_modules",
  "react-native-vlc-media-player",
  "android",
  "build.gradle"
);
const androidGradleContent = fs.readFileSync(androidGradleFile, "utf8");
const legacyProguard = /getDefaultProguardFile\(\s*(["'])proguard-android\.txt\1\s*\)/g;
const optimizedProguard = /getDefaultProguardFile\(\s*(["'])proguard-android-optimize\.txt\1\s*\)/;

if (legacyProguard.test(androidGradleContent)) {
  const patchedGradle = androidGradleContent.replace(
    legacyProguard,
    (match) => match.replace("proguard-android.txt", "proguard-android-optimize.txt")
  );
  fs.writeFileSync(androidGradleFile, patchedGradle, "utf8");
  console.log("[patch-vlc-media-player] Parche ProGuard para AGP 9 aplicado.");
} else if (optimizedProguard.test(androidGradleContent)) {
  console.log("[patch-vlc-media-player] Parche ProGuard ya aplicado.");
} else {
  throw new Error(
    "[patch-vlc-media-player] No se encontro getDefaultProguardFile esperado en android/build.gradle."
  );
}

const targetFile = path.join(
  __dirname,
  "..",
  "node_modules",
  "react-native-vlc-media-player",
  "VLCPlayer.js"
);

const iosPlayerFile = path.join(path.dirname(targetFile), "ios", "RCTVLCPlayer", "RCTVLCPlayer.m");
const iosPlayer = fs.readFileSync(iosPlayerFile, "utf8");
const subtitleSource = `    _player.media = [VLCMedia mediaWithURL:uri];`;
const sourceWithSubtitle = `${subtitleSource}
    if (_subtitleUri) {
        [_player addPlaybackSlave:_subtitleUri type:VLCMediaPlaybackSlaveTypeSubtitle enforce:YES];
    }`;
const iosReplacements = [
  ["    NSString * _subtitleUri;", "    NSURL * _subtitleUri;"],
  ["    BOOL _autoplay;", "    BOOL _autoplay;\n    BOOL _resumeOnActivation;"],
  ["name:UIApplicationWillResignActiveNotification", "name:UIApplicationDidEnterBackgroundNotification"],
  ["name:UIApplicationWillEnterForegroundNotification", "name:UIApplicationDidBecomeActiveNotification"],
  ["@selector(applicationWillResignActive:)", "@selector(applicationDidEnterBackground:)"],
  ["@selector(applicationWillEnterForeground:)", "@selector(applicationDidBecomeActive:)"],
  [`- (void)applicationWillEnterForeground:(NSNotification *)notification
{
    if (!_paused)
        [self play];
}

- (void)applicationWillResignActive:(NSNotification *)notification
{
    if (!_paused)
        [self play];
}`, `- (void)applicationDidBecomeActive:(NSNotification *)notification
{
    if (_resumeOnActivation) {
        _resumeOnActivation = NO;
        [self play];
    }
}

- (void)applicationDidEnterBackground:(NSNotification *)notification
{
    VLCMediaPlayerState state = _player.state;
    _resumeOnActivation = !_paused &&
        (state == VLCMediaPlayerStatePlaying || state == VLCMediaPlayerStateOpening || state == VLCMediaPlayerStateBuffering);
    if (_resumeOnActivation) {
        [_player pause];
    }
}`],
  [`- (void)play
{
    if (_player) {`, `- (void)play
{
    if ([UIApplication sharedApplication].applicationState == UIApplicationStateBackground) {
        _resumeOnActivation = _player != nil;
        return;
    }
    if (_player) {`],
  ["- (void)pause\n{\n", "- (void)pause\n{\n    _resumeOnActivation = NO;\n"],
  ["    if (_autoplay)\n        [_player play];", "    if (_autoplay && !_paused)\n        [self play];"],
  ['    int initType = [source objectForKey:@"initType"];', '    int initType = [[source objectForKey:@"initType"] intValue];'],
  ['    NSDictionary* initOptions = [source objectForKey:@"initOptions"];', '    NSArray *initOptions = [source objectForKey:@"initOptions"];'],
  [subtitleSource, sourceWithSubtitle],
  [`    NSURL *url = [NSURL URLWithString:subtitleUri];\n    \n    if (url.absoluteString.length != 0 && _player) {
        _subtitleUri = url;
        [_player addPlaybackSlave:_subtitleUri type:VLCMediaPlaybackSlaveTypeSubtitle enforce:YES];
    } else {
        NSLog(@"Invalid subtitle URI: %@", subtitleUri);
    }`, `    _subtitleUri = subtitleUri.length ? [NSURL URLWithString:subtitleUri] : nil;
    if (_subtitleUri && _player) {
        [_player addPlaybackSlave:_subtitleUri type:VLCMediaPlaybackSlaveTypeSubtitle enforce:YES];
    }`],
];

let patchedIosPlayer = iosPlayer;
for (const [original, replacement] of iosReplacements) {
  if (patchedIosPlayer.includes(replacement)) continue;
  if (!patchedIosPlayer.includes(original)) {
    throw new Error("[patch-vlc-media-player] No se encontró el bloque esperado del reproductor iOS.");
  }
  patchedIosPlayer = patchedIosPlayer.replace(original, replacement);
}
if (patchedIosPlayer !== iosPlayer) {
  fs.writeFileSync(iosPlayerFile, patchedIosPlayer, "utf8");
  console.log("[patch-vlc-media-player] Subtítulos y reproducción en primer plano de VLC para iOS corregidos.");
}

const sourceNeedle = "const source = resolveAssetSource(this.props.source) || {};";
const sourceReplacement = `const resolvedSource = resolveAssetSource(this.props.source) || {};
    const source = {
      ...resolvedSource,
      initOptions: Array.isArray(resolvedSource.initOptions)
        ? [...resolvedSource.initOptions]
        : [],
    };`;

const initOptionsNeedle = "    source.initOptions = source.initOptions || [];\n\n";

if (!fs.existsSync(targetFile)) {
  console.warn("[patch-vlc-media-player] VLCPlayer.js no existe. Se omite el parche.");
  process.exit(0);
}

const originalContent = fs.readFileSync(targetFile, "utf8");

if (originalContent.includes("const resolvedSource = resolveAssetSource(this.props.source) || {};")) {
  console.log("[patch-vlc-media-player] Parche ya aplicado.");
  process.exit(0);
}

if (!originalContent.includes(sourceNeedle)) {
  console.warn("[patch-vlc-media-player] No se encontró el bloque source esperado.");
  process.exit(0);
}

let nextContent = originalContent.replace(sourceNeedle, sourceReplacement);
nextContent = nextContent.replace(initOptionsNeedle, "");

fs.writeFileSync(targetFile, nextContent, "utf8");
console.log("[patch-vlc-media-player] Parche aplicado correctamente.");
