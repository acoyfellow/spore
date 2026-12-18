// Host CLI is AArch64. The code it verifies is x86-64, not guest-native.
export const ZERO = Object.freeze({
  version: '0.12.0', size: 2968536,
  sha256: 'b62b02b8bce2604906789c2488b5e5acf74b5936d7f4169475b381197685aaa6',
  asset: 'zero-linux-musl-arm64',
});
export const ZERO_VERIFY = `/opt/spore/zero verify-leaf --hex 'b8 2a 00 00 00 c3' --json`;
export async function loadZero({bucket,fetchImpl,allowRelease}) {
  const obj = await bucket?.get?.(`zerolang/v${ZERO.version}/${ZERO.asset}`);
  let source = obj;
  if (!source && allowRelease) {
    const url = ['https:', '', 'github.com', 'vercel-labs', 'zerolang', 'releases', 'download', `v${ZERO.version}`, ZERO.asset].join('/');
    source = await fetchImpl(url,{redirect:'follow'});
    if (!source.ok) {throw new Error('Zero release unavailable');}
  }
  if (!source) {throw new Error('Zero unavailable');}
  const data=new Uint8Array(await source.arrayBuffer());
  if(data.length!==ZERO.size) {throw new Error('Zero size mismatch');}
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==ZERO.sha256) {throw new Error('Zero checksum mismatch');}
  return data;
}
