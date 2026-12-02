import { expect, type Locator } from "@playwright/test";

// Playwright runs Chromium on the host OS. Text editors use different keys
// for the document boundaries on macOS and on Linux/Windows.
export const documentStart = process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home";
export const documentEnd = process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End";

/**
 * Moves a rich-text caret to the document start. ProseMirror restores its
 * stored selection when a collapsed caret reaches the start within 200 ms of
 * focus, treating it as a browser focus reset, so retry until the caret stays.
 */
export async function pressRichTextDocumentStart(editor: Locator) {
  await expect(async () => {
    await editor.press(documentStart);
    const atStart = await editor.evaluate((node) => {
      const selection = node.ownerDocument.getSelection();
      if (!selection?.rangeCount || !selection.isCollapsed || !selection.focusNode) return false;
      const before = node.ownerDocument.createRange();
      before.setStart(node, 0);
      before.setEnd(selection.focusNode, selection.focusOffset);
      return before.toString() === "";
    });
    expect(atStart).toBe(true);
  }).toPass();
}
