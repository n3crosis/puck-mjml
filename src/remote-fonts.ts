import { createContext } from "react";

export const RemoteFontsContext = createContext(true);

/** Apply browser policy before the first document resource can be discovered. */
export function previewWithoutRemoteFonts(html: string): string {
  const policy = `<meta http-equiv="Content-Security-Policy" content="font-src data:; style-src 'unsafe-inline'">`;
  return html.replace(/^(\s*<!doctype html\s*>)?/i, (doctype) => doctype + policy);
}
