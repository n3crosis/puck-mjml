// Stylesheets live beside the editor: the root entry is a re-export barrel that
// side-effect-aware bundlers skip, which would drop its CSS imports.
import "@puckeditor/core/puck.css";
import "./style.css";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Puck,
  createUsePuck,
  type Data,
  type Plugin,
  type Overrides,
  type Viewports,
} from "@puckeditor/core";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { ExportIcon } from "@phosphor-icons/react/dist/csr/Export";
import { MonitorIcon } from "@phosphor-icons/react/dist/csr/Monitor";
import { EmailExportDialog } from "./EmailExportDialog";
import { BlockPaletteItem } from "./BlockPaletteItem";
import { EmailOutline } from "./EmailOutline";
import { SelectionActionBar } from "./SelectionActionBar";
import { EditorComponentOverlay } from "./EditorComponentOverlay";
import { emailFieldTypes } from "./editor-field-types";
import { PropertyFieldLabel, PropertyInspector } from "./PropertyInspector";
import { createNativeDragPreview, NativeDragPreviewProvider } from "./native-drag-preview";
import { createEmailConfig } from "./config";
import { compileEmail } from "./export";
import { sanitizeDocumentRichText } from "./normalize";
import { previewWithoutRemoteFonts, RemoteFontsContext } from "./remote-fonts";
import { TailwindRuntimeContext } from "./canvas-tailwind";
import { usePreviewFocus } from "./preview-focus";
import { RawHtmlPolicy } from "./RawHtmlPolicy";
import type { CompiledEmail, EmailDocument } from "./types";
import type { EmailEditorProps } from "./editor-types";

// Hosts may reorder JSON object keys while saving or echoing a draft. Only
// document content, including array order, should reset selection and history.
const fingerprint = (value: EmailDocument) =>
  JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );
// Puck otherwise creates a new empty plugin array when host props update,
// rebuilding slot renderers and unmounting focused inline text editors.
const editorPlugins: Plugin[] = [];
// Changing this reference reruns Puck's viewport initialization, which replaces
// its sole history snapshot before the first debounced edit is committed.
const editorViewports: Viewports = [
  { width: 800, label: "Desktop", icon: <MonitorIcon size={16} aria-hidden="true" /> },
  { width: 390, label: "Mobile" },
];
const usePuck = createUsePuck();

const HeaderActionsContext = createContext<{
  allowRawHtml: boolean;
  showPublish: boolean;
  actions: ReactNode;
}>({ allowRawHtml: false, showPublish: false, actions: null });

// Puck uses overrides as component types. Keep this type stable while context
// supplies current host content, so a host render cannot replace focused controls.
const EditorHeaderActions: Overrides["headerActions"] = ({ children }) => {
  const { allowRawHtml, showPublish, actions } = useContext(HeaderActionsContext);
  return (
    <>
      <RawHtmlPolicy enabled={allowRawHtml} />
      {showPublish && children}
      {actions}
    </>
  );
};

// Retain Puck's native controls while giving tablet canvases room to work.
// This stable override changes only UI state, never document data or history.
const ResponsiveEditorLayout: Overrides["puck"] = ({ children }) => {
  const left = usePuck((state) => state.appState.ui.leftSideBarVisible);
  const right = usePuck((state) => state.appState.ui.rightSideBarVisible);
  const dispatch = usePuck((state) => state.dispatch);
  const [tablet, setTablet] = useState(false);
  const previous = useRef({ left, right });

  useEffect(() => {
    const query = window.matchMedia("(min-width: 638px) and (max-width: 1000px)");
    const update = () => setTablet(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const was = previous.current;
    previous.current = { left, right };
    if (tablet && left && right) {
      dispatch({
        type: "setUi",
        // A newly opened panel wins. On initial load/resize, retain Fields.
        ui: !was.left ? { rightSideBarVisible: false } : { leftSideBarVisible: false },
        recordHistory: false,
      });
    }
  }, [tablet, left, right, dispatch]);

  return <>{children}</>;
};

export function EmailEditor({
  value,
  onChange,
  onPublish,
  onUploadImage,
  allowRawHtml = false,
  allowLocalImages = false,
  allowRemoteFonts = true,
  tailwindRuntime,
  headerTitle = "Puck MJML",
  headerActions,
  className,
  plugins = editorPlugins,
}: EmailEditorProps) {
  const dragPreview = useMemo(createNativeDragPreview, []);
  useEffect(() => () => dragPreview.reset(), [dragPreview]);
  const [editorData, setEditorData] = useState(() => sanitizeDocumentRichText(value));
  const [editorKey, setEditorKey] = useState(0);
  // Revoke immediately. Grant only after controlled document replacement has committed.
  const [fontPermission, setFontPermission] = useState(allowRemoteFonts);
  useEffect(() => setFontPermission(allowRemoteFonts), [allowRemoteFonts]);
  const fontsEnabled = allowRemoteFonts && fontPermission;
  const [previewDocument, setPreviewDocument] = useState<EmailDocument | null>(null);
  const previewOpen = previewDocument !== null;
  const [exportDocument, setExportDocument] = useState<EmailDocument | null>(null);
  const [previewWidth, setPreviewWidth] = useState<"desktop" | "mobile">("desktop");
  const previewInput = useMemo(
    () => previewDocument && { document: previewDocument, allowRawHtml, allowLocalImages },
    [previewDocument, allowRawHtml, allowLocalImages],
  );
  const [previewCompilation, setPreviewCompilation] = useState<{
    input: typeof previewInput;
    result?: CompiledEmail;
    error?: string;
  }>();
  // Never commit HTML or warnings from an older document, trust policy, or
  // closed preview, including the render before compilation effects run.
  const currentPreview =
    previewCompilation?.input === previewInput ? previewCompilation : undefined;
  const compiled = currentPreview?.result;
  const previewError = currentPreview?.error;
  const compiling = Boolean(previewInput && !currentPreview);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  usePreviewFocus(previewOpen, dialogRef, previewButtonRef);
  const workspaceInert = previewOpen || Boolean(exportDocument);
  const workspaceRef = useCallback(
    (workspace: HTMLDivElement | null) => {
      // React 18 drops the unknown boolean JSX attribute. Setting the DOM
      // attribute in the commit works with both supported React versions.
      workspace?.toggleAttribute("inert", workspaceInert);
    },
    [workspaceInert],
  );
  const currentData = useRef(editorData);
  // Keep Puck's component renderers stable when the host recreates its upload callback.
  const uploadCallback = useRef(onUploadImage);
  uploadCallback.current = onUploadImage;
  const uploadImage = useCallback((file: File) => {
    const upload = uploadCallback.current;
    if (!upload) return Promise.reject(new Error("Image upload is unavailable"));
    return upload(file);
  }, []);
  const uploadEnabled = Boolean(onUploadImage);
  const importedRoot = [
    editorData.root.props?.attributeDefaults,
    editorData.root.props?.bodyAttributes,
  ].some(
    (entries) => Array.isArray(entries) && entries.some((entry) => entry?.source === "import"),
  );
  const config = useMemo(() => {
    const next = createEmailConfig(
      uploadEnabled ? uploadImage : undefined,
      allowRawHtml,
      allowLocalImages,
    );
    // Missing imported root controls represent native inheritance, not a new
    // document awaiting defaults. Puck otherwise injects visual defaults before
    // recording its first history snapshot, which looks like a deliberate edit
    // to the import baselines (font, body width/background, and future fields).
    // Do this before hydration; later user choices, including default values,
    // remain ordinary editable data and undo restores the exact source omissions.
    if (importedRoot && next.root) next.root.defaultProps = undefined;
    return next;
  }, [uploadEnabled, uploadImage, allowRawHtml, allowLocalImages, importedRoot]);

  useEffect(() => {
    // Controlled hosts commonly echo the exact object emitted by handleChange.
    // Skip whole-document serialization, including embedded image data, in that case.
    if (value === currentData.current) return;
    const next = sanitizeDocumentRichText(value);
    const normalizedCurrent = sanitizeDocumentRichText(currentData.current);
    // Equivalent host input must not remount Puck or clear its undo history.
    if (fingerprint(next) !== fingerprint(normalizedCurrent)) {
      dragPreview.reset();
      currentData.current = next;
      setEditorData(next);
      setEditorKey((key) => key + 1);
      setPreviewDocument(null);
      setExportDocument((openDocument) => (openDocument ? next : null));
    }
  }, [value]);

  useEffect(() => {
    if (!previewInput) return;
    let cancelled = false;
    const { document, allowRawHtml, allowLocalImages } = previewInput;
    Promise.resolve()
      .then(() =>
        cancelled ? undefined : compileEmail(document, { allowRawHtml, allowLocalImages }),
      )
      .then(
        (result) => {
          if (!cancelled && result) setPreviewCompilation({ input: previewInput, result });
        },
        (error: unknown) => {
          if (!cancelled)
            setPreviewCompilation({
              input: previewInput,
              error:
                error instanceof Error && error.message ? error.message : "Unable to compile email",
            });
        },
      );
    return () => {
      cancelled = true;
    };
  }, [previewInput]);

  useEffect(() => {
    if (!previewOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewDocument(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewOpen]);

  const handleChange = (next: Data) => {
    const document = next as EmailDocument;
    currentData.current = document;
    // Async edits such as pending uploads can finish while the workspace is
    // inert. Host echoes intentionally skip replacement, so refresh open
    // dialogs here without remounting Puck or changing its history.
    setPreviewDocument((openDocument) => (openDocument ? document : null));
    setExportDocument((openDocument) => (openDocument ? document : null));
    onChange(document);
  };

  const headerContent = (
    <>
      {headerActions}
      <button
        type="button"
        className="pm-preview-button"
        ref={previewButtonRef}
        aria-label="Preview email"
        onClick={() => setPreviewDocument(currentData.current)}
      >
        <EyeIcon aria-hidden="true" />
        Preview
      </button>
      <button
        type="button"
        className="pm-preview-button"
        ref={exportButtonRef}
        aria-label="Export email"
        onClick={() => setExportDocument(currentData.current)}
      >
        <ExportIcon aria-hidden="true" />
        Export
      </button>
    </>
  );

  return (
    <TailwindRuntimeContext.Provider value={tailwindRuntime}>
      <div
        className={["pm-editor", headerActions ? "pm-editor--custom-header" : "", className]
          .filter(Boolean)
          .join(" ")}
      >
        <div
          className="pm-editor-workspace"
          ref={workspaceRef}
          style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
        >
          <RemoteFontsContext.Provider value={fontsEnabled}>
            <NativeDragPreviewProvider bridge={dragPreview}>
              <HeaderActionsContext.Provider
                value={{ allowRawHtml, showPublish: Boolean(onPublish), actions: headerContent }}
              >
                <Puck
                  key={editorKey}
                  config={config}
                  plugins={plugins}
                  dnd={{ enableDragHandle: true }}
                  height="100%"
                  data={editorData as Data}
                  onChange={handleChange}
                  onAction={dragPreview.onAction}
                  onPublish={onPublish ? (data) => onPublish(data as EmailDocument) : undefined}
                  overrides={{
                    puck: ResponsiveEditorLayout,
                    drawerItem: BlockPaletteItem,
                    outline: EmailOutline,
                    actionBar: SelectionActionBar,
                    componentOverlay: EditorComponentOverlay,
                    fieldTypes: emailFieldTypes,
                    fields: PropertyInspector,
                    fieldLabel: PropertyFieldLabel,
                    headerActions: EditorHeaderActions,
                  }}
                  headerTitle={headerTitle}
                  viewports={editorViewports}
                />
              </HeaderActionsContext.Provider>
            </NativeDragPreviewProvider>
          </RemoteFontsContext.Provider>
        </div>
        {exportDocument && (
          <EmailExportDialog
            document={exportDocument}
            allowRawHtml={allowRawHtml}
            allowLocalImages={allowLocalImages}
            onClose={() => setExportDocument(null)}
            restoreRef={exportButtonRef}
          />
        )}
        {previewOpen && (
          <dialog
            ref={dialogRef}
            className="pm-preview-backdrop"
            aria-label="Email preview"
            onCancel={(event) => {
              event.preventDefault();
              setPreviewDocument(null);
            }}
            onClose={() => {
              // Ignore a queued close from an effect cleanup if the modal has
              // already reopened (for example React StrictMode replay).
              if (!dialogRef.current?.open) setPreviewDocument(null);
            }}
            onMouseDown={(event) => {
              if (event.target !== event.currentTarget) return;
              // The native mousedown focus action runs after this handler and
              // can undo focus restoration once the dialog has been removed.
              event.preventDefault();
              setPreviewDocument(null);
            }}
          >
            <section className="pm-preview-dialog">
              <span
                tabIndex={0}
                data-preview-focus-guard="start"
                aria-hidden="true"
                style={{ position: "fixed", width: 1, height: 1, overflow: "hidden", opacity: 0 }}
              />
              <header className="pm-preview-header">
                <div>
                  <strong>Email preview</strong>
                  <span>Rendered by MJML</span>
                </div>
                <div className="pm-preview-actions">
                  <button
                    type="button"
                    aria-pressed={previewWidth === "desktop"}
                    onClick={() => setPreviewWidth("desktop")}
                  >
                    Responsive
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewWidth === "mobile"}
                    onClick={() => setPreviewWidth("mobile")}
                  >
                    Mobile
                  </button>
                  <button
                    type="button"
                    aria-label="Close preview"
                    onClick={() => setPreviewDocument(null)}
                  >
                    Close
                  </button>
                </div>
              </header>
              <p className="pm-preview-help">
                Scroll the email with your mouse or touch. Keyboard focus stays on preview controls
                so Escape can close the preview.
              </p>
              {compiling && <p className="pm-preview-status">Rendering preview…</p>}
              {previewError && (
                <p className="pm-preview-error" role="alert">
                  {previewError}
                </p>
              )}
              {compiled?.errors.length ? (
                <div className="pm-preview-errors" role="alert">
                  <strong>MJML warnings</strong>
                  <ul>
                    {compiled.errors.map((error, index) => (
                      <li key={index}>
                        {error.line ? `Line ${error.line}: ` : ""}
                        {error.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {compiled && !compiling && (
                <div className="pm-preview-stage">
                  <iframe
                    title="Rendered email"
                    sandbox=""
                    tabIndex={-1}
                    data-preview-keep-control-focus=""
                    srcDoc={fontsEnabled ? compiled.html : previewWithoutRemoteFonts(compiled.html)}
                    className={
                      previewWidth === "mobile" ? "pm-preview-mobile" : "pm-preview-desktop"
                    }
                  />
                </div>
              )}
              <span
                tabIndex={0}
                data-preview-focus-guard="end"
                aria-hidden="true"
                style={{ position: "fixed", width: 1, height: 1, overflow: "hidden", opacity: 0 }}
              />
            </section>
          </dialog>
        )}
      </div>
    </TailwindRuntimeContext.Provider>
  );
}
