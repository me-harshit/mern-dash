import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, Node, generateHTML, generateJSON, mergeAttributes, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { TextStyleKit } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import { Placeholder } from '@tiptap/extensions';
import { Modal, ConfirmDialog } from './Overlay.jsx';
import Button from './Button.jsx';
import { FormField, Input } from './Form.jsx';
import { embedUrl, htmlSignature as signature, isEmptyHtml } from './richTextUtils.js';

/**
 * Rich-text editor (replaces legacy CKEditor) with an HTML source mode.
 *   <RichTextEditor id="description" value={html} onChange={setHtml} placeholder="…" />
 * Legacy CKEditor HTML that the visual editor can't keep intact (e.g. a video wrapped in a link, unusual markup) opens
 * in HTML mode, so saving never drops content. The server sanitizes the HTML again on save (utils/html.js projectHtml).
 * Videos: only hosts the server keeps (richTextUtils VIDEO_HOSTS = server PROJECT_HTML.allowedIframeHostnames).
 */

const Iframe = Node.create({
  name: 'iframe',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      width: { default: '640' },
      height: { default: '360' },
      title: { default: null },
      allow: { default: null },
      allowfullscreen: { default: 'true' },
      frameborder: { default: '0' },
    };
  },
  parseHTML() {
    return [{ tag: 'iframe' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'ui-rte-video' }, ['iframe', mergeAttributes(HTMLAttributes)]];
  },
});

const EXTENSIONS = (placeholder) => [
  StarterKit.configure({ link: { openOnClick: false, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } } }),
  TextStyleKit,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Image.configure({ allowBase64: true }),
  TableKit.configure({ table: { resizable: false } }),
  Iframe,
  Placeholder.configure({ placeholder }),
];

/** Can the visual editor hold this HTML without losing anything? (headless round trip, once per mount) */
function losesContent(html) {
  if (isEmptyHtml(html)) return false;
  try {
    const ext = EXTENSIONS('');
    return signature(html) !== signature(generateHTML(generateJSON(html, ext), ext));
  } catch {
    return true;
  }
}

function ToolButton({ icon, label, active, disabled, onClick }) {
  return (
    <button
      type="button"
      className={`ui-rte-btn${active ? ' active' : ''}`}
      aria-label={label}
      aria-pressed={active ?? undefined}
      title={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep the editor selection
      onClick={onClick}
    >
      <i className={`fa-solid ${icon}`} aria-hidden="true" />
    </button>
  );
}

const BLOCKS = [
  { value: 'p', label: 'Paragraph' },
  { value: '2', label: 'Heading' },
  { value: '3', label: 'Subheading' },
  { value: '4', label: 'Small heading' },
];

export function RichTextEditor({ id, value = '', onChange, placeholder = 'Write here…', invalid, minHeight = 180 }) {
  const [lossy] = useState(() => losesContent(value)); // decided once, when the editor opens
  const [mode, setMode] = useState(null); // 'visual' | 'html' once the admin switches; null = automatic
  const [dialog, setDialog] = useState(null); // { kind: 'link' | 'image' | 'video', value, error }
  const [confirmVisual, setConfirmVisual] = useState(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const editor = useEditor({
    extensions: EXTENSIONS(placeholder),
    content: value || '',
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { id: id ? `${id}-visual` : undefined, class: 'ui-rte-content', 'aria-multiline': 'true', role: 'textbox' } },
    onUpdate: ({ editor: e }) => onChangeRef.current?.(e.isEmpty && !e.getHTML().includes('<img') ? '' : e.getHTML()),
  });

  const currentMode = mode ?? (lossy ? 'html' : 'visual');

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            block: e.isActive('heading', { level: 2 }) ? '2' : e.isActive('heading', { level: 3 }) ? '3' : e.isActive('heading', { level: 4 }) ? '4' : 'p',
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            underline: e.isActive('underline'),
            strike: e.isActive('strike'),
            bullet: e.isActive('bulletList'),
            ordered: e.isActive('orderedList'),
            quote: e.isActive('blockquote'),
            link: e.isActive('link'),
            left: e.isActive({ textAlign: 'left' }),
            center: e.isActive({ textAlign: 'center' }),
            right: e.isActive({ textAlign: 'right' }),
            table: e.isActive('table'),
            undo: e.can().undo(),
            redo: e.can().redo(),
          }
        : {},
  });

  // a value replaced from outside (e.g. form reset) while in visual mode
  useEffect(() => {
    if (!editor || currentMode !== 'visual') return;
    const html = editor.isEmpty ? '' : editor.getHTML();
    if ((value || '') !== html && !(isEmptyHtml(value) && editor.isEmpty)) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value, editor, currentMode]);

  const toVisual = (force) => {
    if (!editor) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
    if (!force && !isEmptyHtml(value) && signature(value) !== signature(editor.getHTML())) {
      setConfirmVisual(true);
      return;
    }
    setConfirmVisual(false);
    setMode('visual');
    if (force) onChangeRef.current?.(editor.isEmpty ? '' : editor.getHTML());
  };

  const chain = () => editor.chain().focus();
  const setBlock = (v) => (v === 'p' ? chain().setParagraph().run() : chain().toggleHeading({ level: Number(v) }).run());

  const submitDialog = () => {
    const v = (dialog.value || '').trim();
    if (dialog.kind === 'link') {
      if (!v) chain().extendMarkRange('link').unsetLink().run();
      else if (!/^(https?:\/\/|mailto:)/i.test(v)) return setDialog({ ...dialog, error: 'Start the link with https:// or mailto:' });
      else chain().extendMarkRange('link').setLink({ href: v }).run();
    } else if (dialog.kind === 'image') {
      if (!/^https?:\/\//i.test(v)) return setDialog({ ...dialog, error: 'Paste the image’s web address (https://…).' });
      chain().setImage({ src: v, alt: dialog.alt || '' }).run();
    } else {
      const src = embedUrl(v);
      if (!src) return setDialog({ ...dialog, error: 'Use a YouTube, Vimeo, Loom, Google Drive or gts.ai video link.' });
      chain().insertContent({ type: 'iframe', attrs: { src, allow: 'autoplay; fullscreen' } }).run();
    }
    setDialog(null);
  };

  const dialogTitle = useMemo(() => ({ link: 'Link', image: 'Insert image', video: 'Embed video' })[dialog?.kind], [dialog?.kind]);

  if (!editor) return null;
  const s = state || {};
  return (
    <div className={`ui-rte${invalid ? ' is-invalid' : ''}`}>
      <div className="ui-rte-toolbar" role="toolbar" aria-label="Formatting">
        {currentMode === 'visual' ? (
          <>
            <select className="ui-rte-block" aria-label="Text style" value={s.block} onChange={(e) => setBlock(e.target.value)}>
              {BLOCKS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
            <span className="ui-rte-sep" />
            <ToolButton icon="fa-bold" label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()} />
            <ToolButton icon="fa-italic" label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()} />
            <ToolButton icon="fa-underline" label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()} />
            <ToolButton icon="fa-strikethrough" label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()} />
            <span className="ui-rte-sep" />
            <ToolButton icon="fa-list-ul" label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()} />
            <ToolButton icon="fa-list-ol" label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()} />
            <ToolButton icon="fa-quote-left" label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()} />
            <span className="ui-rte-sep" />
            <ToolButton icon="fa-align-left" label="Align left" active={s.left} onClick={() => chain().setTextAlign('left').run()} />
            <ToolButton icon="fa-align-center" label="Align center" active={s.center} onClick={() => chain().setTextAlign('center').run()} />
            <ToolButton icon="fa-align-right" label="Align right" active={s.right} onClick={() => chain().setTextAlign('right').run()} />
            <span className="ui-rte-sep" />
            <ToolButton icon="fa-link" label="Link" active={s.link} onClick={() => setDialog({ kind: 'link', value: editor.getAttributes('link').href || '' })} />
            <ToolButton icon="fa-image" label="Insert image" onClick={() => setDialog({ kind: 'image', value: '', alt: '' })} />
            <ToolButton icon="fa-film" label="Embed video" onClick={() => setDialog({ kind: 'video', value: '' })} />
            {s.table ? (
              <>
                <ToolButton icon="fa-table-rows" label="Add row" onClick={() => chain().addRowAfter().run()} />
                <ToolButton icon="fa-table-columns" label="Add column" onClick={() => chain().addColumnAfter().run()} />
                <ToolButton icon="fa-trash-can" label="Delete table" onClick={() => chain().deleteTable().run()} />
              </>
            ) : (
              <ToolButton icon="fa-table" label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
            )}
            <ToolButton icon="fa-horizontal-rule" label="Divider" onClick={() => chain().setHorizontalRule().run()} />
            <span className="ui-rte-sep" />
            <ToolButton icon="fa-rotate-left" label="Undo" disabled={!s.undo} onClick={() => chain().undo().run()} />
            <ToolButton icon="fa-rotate-right" label="Redo" disabled={!s.redo} onClick={() => chain().redo().run()} />
          </>
        ) : (
          <span className="ui-rte-mode-note">
            <i className="fa-solid fa-code" aria-hidden="true" /> HTML
          </span>
        )}
        <button
          type="button"
          className="ui-rte-mode"
          aria-pressed={currentMode === 'html'}
          onClick={() => (currentMode === 'visual' ? setMode('html') : toVisual(false))}
        >
          {currentMode === 'visual' ? 'Edit HTML' : 'Visual editor'}
        </button>
      </div>

      {currentMode === 'html' && lossy && mode === null && (
        <p className="ui-rte-notice">
          <i className="fa-solid fa-circle-info" aria-hidden="true" /> This text has formatting the visual editor can’t keep (from the old editor), so it opens as
          HTML. Nothing is lost when you save.
        </p>
      )}

      {currentMode === 'visual' ? (
        <EditorContent editor={editor} className="ui-rte-body" style={{ '--rte-min': `${minHeight}px` }} />
      ) : (
        <textarea
          id={id}
          className="ui-rte-source"
          spellCheck={false}
          value={value || ''}
          style={{ minHeight: Math.max(minHeight, 220) }}
          onChange={(e) => onChange?.(e.target.value)}
          aria-label="HTML source"
        />
      )}

      <Modal
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        title={dialogTitle}
        size="sm"
        footer={
          <>
            <Button variant="cancel" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={submitDialog}>{dialog?.kind === 'link' && !dialog?.value ? 'Remove link' : 'Insert'}</Button>
          </>
        }
      >
        {dialog && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitDialog();
            }}
          >
            <FormField
              label={dialog.kind === 'link' ? 'Web address' : dialog.kind === 'image' ? 'Image address' : 'Video link'}
              error={dialog.error}
              hint={dialog.kind === 'video' ? 'YouTube, Vimeo, Loom, Google Drive or gts.ai' : undefined}
            >
              <Input autoFocus value={dialog.value} invalid={Boolean(dialog.error)} placeholder="https://" onChange={(e) => setDialog({ ...dialog, value: e.target.value, error: null })} />
            </FormField>
            {dialog.kind === 'image' && (
              <FormField label="Description" hint="for screen readers">
                <Input value={dialog.alt} onChange={(e) => setDialog({ ...dialog, alt: e.target.value })} />
              </FormField>
            )}
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmVisual}
        title="Switch to the visual editor?"
        message="Some of this HTML can’t be shown in the visual editor (for example videos wrapped in links or unusual markup). Switching keeps the text but may drop that formatting."
        confirmText="Switch anyway"
        onConfirm={() => toVisual(true)}
        onCancel={() => setConfirmVisual(false)}
      />
    </div>
  );
}
