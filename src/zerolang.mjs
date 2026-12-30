export const ZERO_VERSION = '0.21.0';
export const ZERO_ASSETS = Object.freeze({
  'zero-darwin-arm64': Object.freeze({size: 29154560, sha256: '5a2090a4e52fc9c80a8043645b8671cf3de8993b00b18f2c278399ac63f1b4e4'}),
  'zero-linux-arm64': Object.freeze({size: 30025576, sha256: '45d9e0a9e60328d56318aa46d7a2b1710d2575d575387888bfb17a8aef43fa4f'}),
  'zero-linux-musl-arm64': Object.freeze({size: 25719424, sha256: '137b8697325fb1e193bf4c221b9d32dd5954f1f77d2a610f250cf70997ceafba'}),
  'zero-linux-x64': Object.freeze({size: 30905480, sha256: 'f989d79df1d823530637db9dd826937a0de7966a74ad661dda138ae88aff3729'}),
});
export const ZERO_DEFAULT_ASSET = 'zero-linux-musl-arm64';
export const ZERO = Object.freeze({
  version: ZERO_VERSION,
  asset: ZERO_DEFAULT_ASSET,
  size: ZERO_ASSETS[ZERO_DEFAULT_ASSET].size,
  sha256: ZERO_ASSETS[ZERO_DEFAULT_ASSET].sha256,
});
export const ZERO_TARGETS = Object.freeze({
  x64: Object.freeze({target: 'linux-x86_64', abi: 'zerolang-leaf-v1', oracle: 'builtin-x64'}),
  arm64: Object.freeze({target: 'linux-aarch64', abi: 'zerolang-leaf-arm64-v1', oracle: 'builtin-arm64'}),
});
export const ZERO_LEAF_HEX = 'b8 2a 00 00 00 c3';
export const ZERO_ARM64_LEAF_HEX = '40 05 80 52 c0 03 5f d6';
export const ZERO_ARM64_TRAP_HEX = '40 05 80 52 00 00 00 00';
export const ZERO_ARM64_TRAP_BYTES = '00 00 00 00';
export const ZERO_ARM64_TRAP_OFFSET = 4;
export const ZERO_VERIFY = `/opt/spore/zero verify-leaf --hex '${ZERO_LEAF_HEX}' --json`;
export const ZERO_VERIFY_ARM64 = `/opt/spore/zero verify-leaf --hex '${ZERO_ARM64_LEAF_HEX}' --target ${ZERO_TARGETS.arm64.target} --json`;
export function zeroAsset(name = ZERO_DEFAULT_ASSET) {
  const pin = ZERO_ASSETS[name];
  if (!pin) {throw new Error('Unknown Zero asset');}
  return Object.freeze({version: ZERO_VERSION, asset: name, size: pin.size, sha256: pin.sha256});
}
export function zeroReleaseUrl(name = ZERO_DEFAULT_ASSET) {
  const pin = zeroAsset(name);
  return ['https:', '', 'github.com', 'vercel-labs', 'zerolang', 'releases', 'download', `v${pin.version}`, pin.asset].join('/');
}
export async function loadZero({bucket,fetchImpl,allowRelease,asset=ZERO_DEFAULT_ASSET}) {
  const pin = zeroAsset(asset);
  const obj = await bucket?.get?.(`zerolang/v${pin.version}/${pin.asset}`);
  let source = obj;
  if (!source && allowRelease) {
    source = await fetchImpl(zeroReleaseUrl(pin.asset),{redirect:'follow'});
    if (!source.ok) {throw new Error('Zero release unavailable');}
  }
  if (!source) {throw new Error('Zero unavailable');}
  const data=new Uint8Array(await source.arrayBuffer());
  if(data.length!==pin.size) {throw new Error('Zero size mismatch');}
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==pin.sha256) {throw new Error('Zero checksum mismatch');}
  return data;
}
