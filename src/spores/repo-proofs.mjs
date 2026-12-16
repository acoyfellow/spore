import {computeEntryHash, GENESIS_HASH, importPublicKeyJwk} from '../receipt-chain.mjs';

const isProofHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

// Only the authorized box's SQLite receipt chain is a source of repository proofs.
// Standalone lab proofs belong to the lab, not to a similarly named repository.
export async function readRepoProof(sql, hash) {
  if (hash === null) {
    const rows = sql.exec('SELECT idx, entry_hash FROM receipt_chain ORDER BY idx DESC LIMIT 60');
    return {items:[...rows].map(row=>({id:row.entry_hash,title:`Receipt #${row.idx} · ${row.entry_hash.slice(0,12)}`}))};
  }
  if (!isProofHash(hash)) {return {bundle:null};}
  const [row] = sql.exec('SELECT idx, receipt_json FROM receipt_chain WHERE entry_hash = ? LIMIT 1',hash);
  if (!row) {return {bundle:null};}
  const r = JSON.parse(row.receipt_json);
  const [key] = sql.exec('SELECT public_jwk FROM receipt_keys WHERE id = 1');
  const prev = r.index === 0 ? GENESIS_HASH : [...sql.exec('SELECT entry_hash FROM receipt_chain WHERE idx = ?',row.idx-1)][0]?.entry_hash;
  if (!key || r.index !== row.idx || r.entryHash !== hash || r.prevHash !== prev || !isProofHash(prev) ||
      !/^[a-f0-9]{128}$/.test(r.signature) || await computeEntryHash(r) !== hash) {return {invalid:true};}
  const {kty,crv,x} = JSON.parse(key.public_jwk);
  const publicKey = {kty,crv,x};
  const signature = Uint8Array.from(r.signature.match(/../g), pair=>Number.parseInt(pair,16));
  const valid = await crypto.subtle.verify('Ed25519',await importPublicKeyJwk(publicKey),signature,new TextEncoder().encode(hash));
  if (!valid) {return {invalid:true};}
  const {index,ts,exitCode,prevHash,beforeTreeHash,afterTreeHash} = r;
  return {bundle:{entryHash:hash,index,ts,exitCode,prevHash,beforeTreeHash,afterTreeHash,signature:r.signature,publicKey,runId:`r${index}-${hash}`}};
}
