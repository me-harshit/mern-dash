/**
 * Shared UI kit — build pages from these instead of inline markup.
 * All pieces render the legacy theme's Bootstrap markup/classes so pages stay faithful to the live site.
 */
import './ui.css';

export { PageLoader, Spinner, Skeleton, SkeletonText, EmptyState } from './Feedback.jsx';
export { default as Button } from './Button.jsx';
export { default as Avatar } from './Avatar.jsx';
export { Card, DetailField, CountUp, StatCard, ProgressBar } from './Card.jsx';
export { Modal, ConfirmDialog, Dropdown, UnsavedChangesPrompt } from './Overlay.jsx';
export { ToastProvider, useToast } from './Toast.jsx';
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
export { MediaRecorderField } from './Recorder.jsx';
export { RadioGroup, CheckboxGroup, Check, Switch, SegmentedControl, StepTabs } from './Choice.jsx';
export { default as PhoneInput } from './PhoneInput.jsx';
export { photoPath, initials, PASSWORD_RULES, isPlausiblePhone, apiErrorMessages, normalizeOptions, formatDateTime, ucfirst } from './utils.js';
export { useOutsideClick, useEscape, useDisclosure, useCountUp, useUnsavedChanges, useServerTable } from './hooks.js';
