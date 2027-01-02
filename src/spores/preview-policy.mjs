export const PREVIEW_SANDBOX_POLICY = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock';

function stripFrameAncestors(csp) {
  const cleaned = String(csp || "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !/^frame-ancestors\b/i.test(part));
  return cleaned.join("; ");
}

export function isolatePreview(response, opts = {}) {
  if (response.status === 101) {return response;}
  const headers = new Headers(response.headers);
  headers.delete('X-Frame-Options');
  const existingCsp = headers.get('Content-Security-Policy');
  if (existingCsp) {
    const sanitized = stripFrameAncestors(existingCsp);
    if (sanitized) {
      headers.set('Content-Security-Policy', sanitized);
    } else {
      headers.delete('Content-Security-Policy');
    }
  }
  if (!opts.customDomain) {
    headers.append('Content-Security-Policy', PREVIEW_SANDBOX_POLICY);
  }
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Cross-Origin-Resource-Policy','cross-origin');
  headers.set('Cache-Control', opts.isPublic ? 'public, max-age=0, must-revalidate' : 'private, no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
