/**
 * Shared UI kit — build pages from these instead of inline markup.
 * Pieces render Bootstrap markup + the 2026 `dm-*` skin (client/public/css/dash-modern.css).
 */
import './ui.css';

export { PageLoader, Spinner, Skeleton, SkeletonText, EmptyState } from './Feedback.jsx';
export { default as Button } from './Button.jsx';
export { default as Avatar } from './Avatar.jsx';
export { Card, DetailField, CountUp, StatCard, ProgressBar } from './Card.jsx';
export { Modal, ConfirmDialog, Dropdown, UnsavedChangesPrompt } from './Overlay.jsx';
export { ToastProvider, useToast } from './Toast.jsx';
export { SignaturePad } from './Signature.jsx';
export { BarChart } from './Chart.jsx';
export { WorldMap } from './WorldMap.jsx';
export {
  FormField,
  Input,
  Textarea,
  PasswordInput,
  PasswordStrength,
  Select,
  MultiSelect,
  FileInput,
  CopyInput,
} from './Form.jsx';
export { DataTable } from './DataTable.jsx';
export { DetailView, StatusPill } from './Detail.jsx';
export { MediaRecorderField } from './Recorder.jsx';
export { LiveWave, Waveform } from './WavRecorder.jsx';
export { useWavRecorder, encodeWav, formatDuration } from './wavAudio.js';
export { RichTextEditor } from './RichText.jsx';
export { UploadDropzone } from './Upload.jsx';
export { embedUrl, VIDEO_HOSTS } from './richTextUtils.js';
export { RadioGroup, ChoiceCards, CheckboxGroup, Check, Switch, SegmentedControl, StepTabs } from './Choice.jsx';
export { default as PhoneInput } from './PhoneInput.jsx';
export { photoPath, initials, PASSWORD_RULES, isPlausiblePhone, apiErrorMessages, normalizeOptions, formatDateTime, ucfirst, toneOf, formatBytes } from './utils.js';
export { useOutsideClick, useEscape, useDisclosure, useCountUp, useUnsavedChanges, useServerTable } from './hooks.js';
