export const ZERO_VERSION = '0.18.2';
export const ZERO_ASSETS = Object.freeze({
  'zero-darwin-arm64': Object.freeze({size: 25452064, sha256: '5130eab4bfc93a2f261c1dc0807db8596679b16d290ee2c9df6b211aacf5a788'}),
  'zero-linux-arm64': Object.freeze({size: 26255472, sha256: '6abdebd769530d73e44a60bc43b7a3b20fb0a272e3a51cb3639efa083802ba8b'}),
  'zero-linux-musl-arm64': Object.freeze({size: 22483376, sha256: 'f2bdcfed64e12c90737e20466d103edda6c89e4a4acfee5e16843d075f098312'}),
  'zero-linux-x64': Object.freeze({size: 26873608, sha256: 'adcc07325ce762a45d3f6f5f8b1c156a964884b7fab65f35f2f23bef5dfc4f84'}),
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
