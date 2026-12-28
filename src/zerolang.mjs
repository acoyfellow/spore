export const ZERO_VERSION = '0.19.0';
export const ZERO_ASSETS = Object.freeze({
  'zero-darwin-arm64': Object.freeze({size: 27309360, sha256: '236e7465aa867f9040c4af10cfb1cccbb7bb596001e269b5aa5217dce1c96465'}),
  'zero-linux-arm64': Object.freeze({size: 28150744, sha256: '4d5d66f8f8ef2874c664571279c055407577ff51479c69e9473201d258fd716e'}),
  'zero-linux-musl-arm64': Object.freeze({size: 24116448, sha256: '0b758504fa322557de5800813644ac961032bf056d6081f8492c0098a8bbe0ec'}),
  'zero-linux-x64': Object.freeze({size: 28891928, sha256: 'd1e4181262f980f4904dc46b65aec801c55895042f4adae3497c5b8ef80cf2b0'}),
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
