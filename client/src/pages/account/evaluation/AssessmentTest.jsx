import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  Button,
  EmptyState,
  FileInput,
  Input,
  MediaRecorderField,
  PageLoader,
  RadioGroup,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /account/evaluation-assessment-test/:randomId — port of legacy user/evaluation/test.blade.php.
 * Left: categories with answered counters; right: one question at a time (legacy owl-carousel) with Prev / Next;
 * countdown at the top; Submit on the last question. Differences from legacy:
 *  - the deadline comes from the server, so a reload continues the same sitting with the real remaining time
 *  - text answers autosave; recordings / files upload as soon as they're made
 *  - mandatory questions are checked before a manual submit; when time runs out everything given is submitted
 */
const FILE_TYPES = ['Voice Recording', 'Video Recording', 'File Upload'];
const AUTOSAVE_MS = 1500;
const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return `${h ? `${pad(h)}:` : ''}${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
const answered = (v) => v != null && String(v).trim() !== '';

function QuestionMedia({ media }) {
  if (!media) return null;
  if (media.type === 'image') return <img className="ui-q-media" src={media.url} alt="" />;
  if (media.type === 'audio') return <audio className="ui-q-media" src={media.url} controls />;
  return <video className="ui-q-media" src={media.url} controls />;
}

export default function AssessmentTest() {
  const { randomId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [answers, setAnswers] = useState({});
  const [pos, setPos] = useState({ cat: 0, q: 0 });
  const [missing, setMissing] = useState([]);
  const [uploading, setUploading] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const dirtyRef = useRef(new Set());
  const geoRef = useRef({});
  const submittedRef = useRef(false);
  const answersRef = useRef({});
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // start (or resume) the sitting
  useEffect(() => {
    let alive = true;
    api
      .post(`/account/evaluation/${encodeURIComponent(randomId)}/start`)
      .then((r) => {
        if (!alive) return;
        // server clock − browser clock, so the countdown follows the server's deadline
        const offset = new Date(r.data.result.serverNow).getTime() - Date.now();
        setAnswers(r.data.answers || {});
        setState({ loading: false, error: null, data: r.data, offset });
      })
      .catch((err) => alive && setState({ loading: false, error: apiErrorMessages(err)[0], data: null }));
    // legacy recorded the candidate's location with the submission (optional)
    navigator.geolocation?.getCurrentPosition(
      (p) => (geoRef.current = { latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => {},
      { timeout: 10000 }
    );
    return () => {
      alive = false;
    };
  }, [randomId]);

  const data = state.data;
  const resultId = data?.result.id;
  const categories = useMemo(() => data?.categories || [], [data]);
  const backTo = data?.assessment.type === 'certification' ? '/account/certification-assessment' : '/account/evaluation-assessment';
  const deadline = data ? new Date(data.result.deadline).getTime() : 0;
  const offset = state.offset || 0;
  const remaining = deadline - (now + offset);

  const submitRef = useRef(() => {});
  useEffect(() => {
    if (!data || done) return undefined;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      // time's up → submit what we have (legacy auto-submitted when the clock hit zero)
      if (deadline - (t + offset) <= 0) submitRef.current(true);
    }, 500);
    return () => clearInterval(id);
  }, [data, done, deadline, offset]);

  const flush = useCallback(async () => {
    if (!resultId || !dirtyRef.current.size) return;
    const ids = [...dirtyRef.current];
    dirtyRef.current.clear();
    const payload = Object.fromEntries(ids.map((id) => [id, answersRef.current[id] ?? '']));
    try {
      await api.put(`/account/evaluation/results/${resultId}/answers`, { answers: payload });
    } catch {
      ids.forEach((id) => dirtyRef.current.add(id)); // retry with the next save
    }
  }, [resultId]);

  // autosave text answers shortly after typing stops
  const [saveTick, setSaveTick] = useState(0);
  useEffect(() => {
    if (!saveTick) return undefined;
    const t = setTimeout(flush, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [saveTick, flush]);

  const setAnswer = (qid, value) => {
    setAnswers((a) => ({ ...a, [qid]: value }));
    setMissing((m) => m.filter((x) => x !== qid));
    dirtyRef.current.add(qid);
    setSaveTick((n) => n + 1);
  };

  const uploadFile = async (qid, file, name) => {
    setUploading((u) => ({ ...u, [qid]: true }));
    const fd = new FormData();
    fd.append('file', file, name || file.name);
    try {
      const r = await api.post(`/account/evaluation/results/${resultId}/files/${qid}`, fd);
      setAnswers((a) => ({ ...a, [qid]: r.data.url }));
      setMissing((m) => m.filter((x) => x !== qid));
    } catch (err) {
      toast.error(apiErrorMessages(err, 'Upload failed, please try again.')[0]);
    } finally {
      setUploading((u) => ({ ...u, [qid]: false }));
    }
  };

  const submit = useCallback(
    async (timeUp = false) => {
      if (submittedRef.current || !resultId) return;
      submittedRef.current = true;
      setSubmitting(true);
      const payload = {};
      categories.forEach((c) => c.questions.forEach((q) => !FILE_TYPES.includes(q.answerType) && (payload[q.id] = answers[q.id] ?? '')));
      try {
        const r = await api.post(`/account/evaluation/results/${resultId}/submit`, { answers: payload, ...geoRef.current });
        setDone(true);
        navigate(backTo, { state: { flash: { type: 'success', message: r.data.message } } });
      } catch (err) {
        submittedRef.current = false;
        setSubmitting(false);
        const miss = err.response?.data?.errors?.missing;
        if (miss?.length && !timeUp) {
          setMissing(miss);
          const ci = categories.findIndex((c) => c.questions.some((q) => miss.includes(q.id)));
          if (ci >= 0) setPos({ cat: ci, q: categories[ci].questions.findIndex((q) => miss.includes(q.id)) });
          toast.error(`Please answer all mandatory questions (${miss.length} left).`);
        } else if (err.response?.status === 422) {
          // already submitted / time up on the server
          setDone(true);
          navigate(backTo, { state: { flash: { type: 'warning', message: err.response.data.error } } });
        } else toast.error(apiErrorMessages(err)[0]);
      }
    },
    [resultId, categories, answers, navigate, toast, backTo]
  );

  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);

  if (state.loading) return <PageLoader />;
  if (state.error) {
    return (
      <>
        <PageHeader title="Assessment" icon="fa fa-clipboard" crumbs={[{ label: 'Assessments', to: '/account/evaluation-assessment' }, { label: 'Test' }]} />
        <div className="card border-0">
          <div className="card-body">
            <EmptyState title={state.error} action={<Button to="/account/evaluation-assessment">Back to Assessments</Button>} />
          </div>
        </div>
      </>
    );
  }

  const cat = categories[pos.cat];
  const question = cat?.questions[pos.q];
  const isLastCat = pos.cat === categories.length - 1;
  const isLast = isLastCat && pos.q === (cat?.questions.length || 1) - 1;
  const total = categories.reduce((n, c) => n + c.questions.length, 0);
  const done_ = categories.reduce((n, c) => n + c.questions.filter((q) => answered(answers[q.id])).length, 0);
  const low = remaining < 60 * 1000;

  const go = (dir) => {
    flush();
    if (dir > 0) {
      if (pos.q < cat.questions.length - 1) setPos({ ...pos, q: pos.q + 1 });
      else if (!isLastCat) setPos({ cat: pos.cat + 1, q: 0 });
    } else if (pos.q > 0) setPos({ ...pos, q: pos.q - 1 });
    else if (pos.cat > 0) setPos({ cat: pos.cat - 1, q: categories[pos.cat - 1].questions.length - 1 });
  };

  const renderAnswer = (q) => {
    const v = answers[q.id] ?? '';
    const invalid = missing.includes(q.id);
    switch (q.answerType) {
      case 'Short Text':
        return <Textarea rows={2} invalid={invalid} placeholder="Enter your answer here..." value={v} onChange={(e) => setAnswer(q.id, e.target.value)} />;
      case 'Text Area':
        return <Textarea rows={6} invalid={invalid} placeholder="Enter your answer here..." value={v} onChange={(e) => setAnswer(q.id, e.target.value)} />;
      case 'Numerical':
        return <Input type="number" invalid={invalid} placeholder="Enter a number" value={v} onChange={(e) => setAnswer(q.id, e.target.value)} />;
      case 'Boolean':
        return <RadioGroup inline name={`q-${q.id}`} value={v} onChange={(x) => setAnswer(q.id, x)} options={[['yes', 'Yes'], ['no', 'No']]} invalid={invalid} />;
      case 'Multiple Choice':
        return <RadioGroup name={`q-${q.id}`} value={v} onChange={(x) => setAnswer(q.id, x)} options={q.options} invalid={invalid} />;
      case 'Voice Recording':
      case 'Video Recording': {
        const kind = q.answerType === 'Voice Recording' ? 'audio' : 'video';
        return <MediaRecorderField kind={kind} value={v} uploading={uploading[q.id]} onRecorded={(blob, ext) => uploadFile(q.id, blob, `${q.id}.${ext}`)} />;
      }
      case 'File Upload':
        return (
          <>
            <FileInput file={null} onChange={(f) => f && uploadFile(q.id, f)} invalid={invalid} placeholder={uploading[q.id] ? 'Uploading…' : 'Choose a file'} preview={false} />
            {v && (
              <p className="fs-12 mt-2 mb-0 text-success">
                <i className="fa fa-check mr-1" />
                Uploaded: <a href={v} target="_blank" rel="noreferrer">{decodeURIComponent(v.split('/').pop())}</a>
              </p>
            )}
          </>
        );
      default:
        return <span className="text-muted">Unrecognized question type: {q.answerType}</span>;
    }
  };

  return (
    <>
      <PageHeader
        title={data.assessment.name}
        icon="fa fa-clipboard"
        crumbs={[{ label: backTo.includes('certification') ? 'Certifications' : 'Assessments', to: backTo }, { label: data.assessment.name }]}
      />

      <div className="card border-0 ui-test">
        <div className="card-header d-flex align-items-center flex-wrap ui-test-head">
          <div className={`ui-countdown${low ? ' ui-countdown-low' : ''}`} role="timer" aria-live={low ? 'assertive' : 'off'}>
            <i className="fa-regular fa-clock mr-2" />
            {clock(remaining)}
          </div>
          <div className="text-muted fs-13 ml-4">
            Answered <strong>{done_}</strong> / {total}
          </div>
          <div className="ml-auto">
            <Button onClick={() => submit(false)} loading={submitting} loadingText="Submitting…" icon="fa-solid fa-paper-plane">
              Submit
            </Button>
          </div>
        </div>
        <div className="dm-test-progress" role="progressbar" aria-label="Answered" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done_}>
          <span style={{ width: `${total ? (done_ / total) * 100 : 0}%` }} />
        </div>
        <div className="card-body p-0">
          <div className="row no-gutters">
            <div className="col-lg-3 ui-test-cats">
              {categories.map((c, i) => {
                const n = c.questions.filter((q) => answered(answers[q.id])).length;
                const hasMissing = c.questions.some((q) => missing.includes(q.id));
                return (
                  <button
                    type="button"
                    key={c.id}
                    className={`ui-test-cat${i === pos.cat ? ' active' : ''}${hasMissing ? ' has-missing' : ''}`}
                    onClick={() => {
                      flush();
                      setPos({ cat: i, q: 0 });
                    }}
                  >
                    <strong>{c.name}</strong>
                    <span>
                      {n}/{c.questions.length}
                    </span>
                    <i className="dm-cat-bar" aria-hidden="true">
                      <b style={{ width: `${c.questions.length ? (n / c.questions.length) * 100 : 0}%` }} />
                    </i>
                  </button>
                );
              })}
            </div>
            <div className="col-lg-9 ui-test-main">
              {cat?.description && <p className="text-muted fs-13">{cat.description}</p>}
              {cat && cat.questions.length > 1 && (
                <div className="dm-qdots" aria-label="Questions in this section">
                  {cat.questions.map((q, j) => (
                    <button
                      type="button"
                      key={q.id}
                      className={`dm-qdot${j === pos.q ? ' dm-current' : ''}${answered(answers[q.id]) ? ' dm-done' : ''}${missing.includes(q.id) ? ' dm-missing' : ''}`}
                      aria-label={`Question ${j + 1}${answered(answers[q.id]) ? ' (answered)' : ''}`}
                      aria-current={j === pos.q ? 'step' : undefined}
                      onClick={() => {
                        flush();
                        setPos({ cat: pos.cat, q: j });
                      }}
                    >
                      {j + 1}
                    </button>
                  ))}
                </div>
              )}
              {question ? (
                <div className="ui-fade" key={question.id}>
                  <div className="ui-test-qnum">
                    Question {pos.q + 1} of {cat.questions.length}
                    {question.mandatory && <span className="text-danger ml-2">* required</span>}
                  </div>
                  <label className="ui-test-qtext">{question.text}</label>
                  {question.hint && <p className="fs-12 text-muted">{question.hint}</p>}
                  <QuestionMedia media={question.media} />
                  <div className="mt-3">{renderAnswer(question)}</div>
                  {missing.includes(question.id) && <p className="text-danger fs-12 mt-2 mb-0">This question is required.</p>}
                </div>
              ) : (
                <EmptyState title="This section has no questions" />
              )}
              <div className="d-flex justify-content-between mt-6">
                <Button variant="cancel" icon="fa-solid fa-arrow-left" onClick={() => go(-1)} disabled={pos.cat === 0 && pos.q === 0}>
                  Previous
                </Button>
                {isLast ? (
                  <Button onClick={() => submit(false)} loading={submitting} loadingText="Submitting…" icon="fa-solid fa-paper-plane">
                    Submit
                  </Button>
                ) : (
                  <Button onClick={() => go(1)}>
                    Next <i className="fa-solid fa-arrow-right ml-1" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <UnsavedChangesPrompt
        when={!done && !submitting}
        title="Leave the assessment?"
        message="Your answers so far are saved, but the timer keeps running while you're away."
      />
    </>
  );
}
