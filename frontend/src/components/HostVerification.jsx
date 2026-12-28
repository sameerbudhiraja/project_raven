import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Play, ShieldCheck } from 'lucide-react';
import { Failure } from './common.jsx';

const reasons = {
  PASS: 'Response matched',
  STATUS: 'Unexpected status',
  INVALID_JSON: 'Invalid JSON',
  MISSING_FIELD: 'Field missing',
  MISMATCH: 'Field value or type differed',
  BODY_TOO_LARGE: 'Response exceeded 64 KiB',
  UNAVAILABLE: 'Could not complete the request',
  ENCODING: 'Unsupported response encoding',
};

const resultColors = { PASS: 'text-emerald-700', FAIL: 'text-red-700', UNKNOWN: 'text-amber-800' };
const scheduleLabels = { ACTIVE: 'Pause', PAUSED: 'Resume', DRAFT: 'Activate' };

function healthColor(item) {
  if (item.coverage === 'UNKNOWN') return 'text-slate-600';
  if (item.health === 'UP') return 'text-emerald-700';
  if (item.health === 'SUSPECT') return 'text-amber-800';
  return 'text-red-700';
}

export function HostVerification({ api, item, refresh, isAdmin }) {
  const [isOpen, setOpen] = useState(false);
  const issue = useMutation({
    gcTime: 0,
    mutationFn: (method) => api.issue(item.id, method),
  });
  const verify = useMutation({
    mutationFn: (id) => api.verify(item.id, id),
    onSuccess: refresh,
  });
  const check = useMutation({
    mutationFn: () => api.check(item.id, item.version),
    onSettled: refresh,
  });
  const isActive = item.state === 'ACTIVE';
  const schedule = useMutation({
    mutationFn: async () => {
      if (isActive) await api.pause(item.id, item.version);
      else await api.activate(item.id, item.version);
    },
    onSettled: refresh,
  });
  const isBusy = issue.isPending || verify.isPending || check.isPending || schedule.isPending;
  const challenge = issue.data;
  const result = check.data;
  const isVerified = item.verified && item.proofUntil && Date.parse(item.proofUntil) > Date.now();
  const canCheck = isAdmin || isVerified;
  const verificationLabel = isVerified ? 'Renew proof' : 'Verify host';
  const isDns = issue.variables === 'dns';
  return (
    <div className="w-full min-w-0">
      {item.nextDueAt && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <strong className={healthColor(item)}>
            {item.coverage === 'UNKNOWN' ? 'Coverage unknown' : item.health}
          </strong>
          <span className="text-slate-600">
            Next check · {new Date(item.nextDueAt).toLocaleString()}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {isVerified && (
          <span className="mr-auto flex items-center gap-1 text-sm text-emerald-700">
            <ShieldCheck size={16} />
            Verified until {new Date(item.proofUntil).toLocaleDateString()}
          </span>
        )}
        <button
          className="secondary"
          disabled={isBusy}
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? 'Hide verification' : verificationLabel}
          {!isOpen && isAdmin && ' (optional)'}
        </button>
        {canCheck && (
          <button className="secondary" disabled={isBusy} onClick={() => check.mutate()}>
            <Play />
            {check.isPending ? 'Checking…' : 'Run check'}
          </button>
        )}
        {(isActive || canCheck) && (
          <button
            className={isActive ? 'secondary' : 'primary'}
            disabled={isBusy}
            onClick={() => schedule.mutate()}
          >
            {schedule.isPending ? 'Updating…' : scheduleLabels[item.state]}
          </button>
        )}
      </div>
      {schedule.error && <Failure error={schedule.error} />}
      {isOpen && (
        <div className="mt-3 rounded-lg bg-slate-50 p-4">
          <strong className="break-all">Verify {new URL(item.url).hostname}</strong>
          <p>
            {isAdmin
              ? 'Host verification is optional for admins.'
              : 'Prove you control this host before Raven sends checks.'}{' '}
            Publish the value in DNS or an HTTPS file. Creating a new value replaces the previous
            challenge.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {['dns', 'http'].map((method) => (
              <button
                key={method}
                className="secondary"
                disabled={isBusy}
                onClick={() => {
                  verify.reset();
                  issue.mutate(method);
                }}
              >
                {method === 'dns' ? 'Create DNS challenge' : 'Create HTTPS challenge'}
              </button>
            ))}
          </div>
          {issue.error && <Failure error={issue.error} />}
          {challenge && challenge.value && (
            <div className="mt-4 grid min-w-0 gap-2">
              <small>{isDns ? 'Add a TXT record at' : 'Serve a plain text file at'}</small>
              <code className="select-all break-all">{challenge.location}</code>
              <small>Use this exact value</small>
              <code className="select-all break-all">{challenge.value}</code>
              <small>
                Expires at {new Date(challenge.expiresAt).toLocaleTimeString()}. Copy the value
                before leaving this page.
              </small>
              <button
                className="primary justify-self-start"
                disabled={isBusy}
                onClick={() => verify.mutate(challenge.id)}
              >
                {verify.isPending ? 'Verifying…' : 'Verify now'}
              </button>
            </div>
          )}
          {verify.error && <Failure error={verify.error} />}
        </div>
      )}
      {check.error && <Failure error={check.error} />}
      {result && (
        <div role="status" className="mt-3 rounded-lg bg-slate-50 p-3">
          <strong className={resultColors[result.outcome]}>{result.outcome}</strong>
          {' · ' + reasons[result.reason]}
          {result.status && ' · HTTP ' + result.status} · {result.durationMs} ms
        </div>
      )}
    </div>
  );
}
