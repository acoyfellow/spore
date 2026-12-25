export const ZERO_VERSION = '0.18.1';
export const ZERO_ASSETS = Object.freeze({
  'zero-darwin-arm64': Object.freeze({size: 18632816, sha256: 'd71228af2870c9488137cddc7c69e82a6248ccdaff7593247ea281c5a5810662'}),
  'zero-linux-arm64': Object.freeze({size: 19922056, sha256: '5268c99b9d2fc991ea58185073d4dbc3d826cf59a4aecbd0be171f4d16b3f4ec'}),
  'zero-linux-musl-arm64': Object.freeze({size: 16977112, sha256: '556af1f70db29ded561c287a0643e4edd29432a34ef6c29de425b55b16dffc2f'}),
  'zero-linux-x64': Object.freeze({size: 20471224, sha256: 'c960ac463503a89fc8ebef24eaf0fba69d18e7fbd30a14458aadb5f6effc9a31'}),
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
