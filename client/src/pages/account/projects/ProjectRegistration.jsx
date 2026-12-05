import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, FormField, Input, SkeletonText, apiErrorMessages, useToast } from '../../../components/ui/index.js';

/**
 * /account/project-registration/:uniqueId — port of legacy user/project/registration.blade.php:
 * the project's registration questions (all required). Answers are saved per user and can be edited;
 * afterwards the server sends you to the next step (qualification test or the steps page).
 */
export default function ProjectRegistration() {
  const { uniqueId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [answers, setAnswers] = useState({});
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/projects/${encodeURIComponent(uniqueId)}/registration`)
      .then((r) => {
        if (!alive) return;
        setState({ key: uniqueId, data: r.data, error: null });
        setAnswers(Object.fromEntries(r.data.questions.map((q) => [q.id, q.answer || ''])));
      })
      .catch((err) => alive && setState({ key: uniqueId, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [uniqueId]);

  const loading = state.key !== uniqueId;
  const { data, error } = state;

  const submit = async (e) => {
    e.preventDefault();
    const missing = Object.fromEntries(data.questions.filter((q) => !String(answers[q.id] || '').trim()).map((q) => [q.id, ['This field is required.']]));
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    try {
      const { data: res } = await api.post(`/account/projects/${encodeURIComponent(uniqueId)}/registration`, { answers });
      toast.success(res.message);
      navigate(res.next?.to || `/account/application-steps/${uniqueId}`);
    } catch (err) {
      setErrors(err.response?.data?.errors || {});
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Project Registration"
        icon="fa-regular fa-clipboard-list"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=applications' }, ...(data ? [{ label: data.project.name, to: `/account/application-steps/${uniqueId}` }] : []), { label: 'Registration' }]}
      />
      <div className="card border-0">
        <div className="card-header">
          <h3 className="card-title">{data ? `Register for ${data.project.name}` : 'Project Registration'}</h3>
        </div>
        <div className="card-body">
          {loading && <SkeletonText lines={6} />}
          {!loading && error && (
            <EmptyState
              title="Registration not available"
              text={error}
              action={
                <Button size="sm" to={`/account/project-details/${uniqueId}`}>
                  View the project
                </Button>
              }
            />
          )}
          {!loading && data && (
            <form onSubmit={submit} noValidate>
              <p className="dm-muted">Initial and essential information is required to commence work on this project.</p>
              <div className="row">
                {data.questions.map((q) => (
                  <FormField key={q.id} label={q.question} required error={errors[q.id]?.[0]} col="col-lg-6 col-md-12">
                    <Input
                      type={q.type}
                      value={answers[q.id] ?? ''}
                      maxLength={2000}
                      invalid={Boolean(errors[q.id])}
                      onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    />
                  </FormField>
                ))}
              </div>
              <div className="d-flex justify-content-end gap-2 mt-2">
                <Button variant="cancel" to={`/account/application-steps/${uniqueId}`}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy} loadingText="Saving…">
                  Submit
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
