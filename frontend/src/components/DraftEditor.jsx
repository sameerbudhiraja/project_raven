import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { evaluateField } from '../../../shared/evaluate-response.js';
import {
  assertion,
  createMonitor,
  monitorIntervalsSec,
} from '../../../shared/schemas/monitor.schema.js';
import { useSubmissionKey } from '../api/useSubmissionKey.js';
import { Failure } from './common.jsx';

function readRule(fields, valueType) {
  const path = fields.get('path');
  const value = fields.get('equals');
  if (valueType === 'boolean') return { path, equals: value === 'true' };
  if (valueType === 'number') return { path, equals: Number(value) };
  return { path, equals: value };
}

const previewMessages = {
  PASS: 'The field matches.',
  MISMATCH: 'The field has a different value or type.',
  INVALID_JSON: 'Enter valid JSON.',
  MISSING_FIELD: 'The sample has no field at that path.',
  BODY_TOO_LARGE: 'Use a sample of 64 KiB or less.',
};

export function DraftEditor({ api, appId, draft, close, saved, isAdmin }) {
  const rule = draft?.assertion;
  const [hasAssertion, setHasAssertion] = useState(!!rule);
  const [valueType, setValueType] = useState(rule ? typeof rule.equals : 'boolean');
  const sample = useRef(null);
  const [preview, setPreview] = useState('');
  function testRule(form) {
    const rule = assertion.safeParse(readRule(new FormData(form), valueType));
    if (!rule.success) {
      setPreview('Check the field path and expected value.');
      return;
    }
    const result = evaluateField(rule.data, sample.current?.value ?? '');
    setPreview(previewMessages[result]);
  }
  const [error, setError] = useState('');
  const getSubmissionKey = useSubmissionKey();
  const saveLabel = draft && draft.state !== 'DRAFT' ? 'Save monitor' : 'Save draft';
  const save = useMutation({
    mutationFn: (input) => {
      if (!draft) return api.createMonitor(appId, input, getSubmissionKey(input));
      return api.updateMonitor(draft.id, draft.version, {
        ...input,
        assertion: input.assertion ?? null,
      });
    },
    onSuccess: saved,
  });

  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const input = createMonitor.safeParse({
      url: fields.get('url'),
      intervalSec: Number(fields.get('intervalSec')),
      expectedStatus: Number(fields.get('expectedStatus')),
      ...(hasAssertion ? { assertion: readRule(fields, valueType) } : {}),
    });
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? 'Check the draft fields.');
      return;
    }
    save.mutate(input.data);
  }
  return (
    <form
      onSubmit={submit}
      onChange={() => {
        setPreview('');
        setError('');
        save.reset();
      }}
    >
      <fieldset className="fields border-t border-slate-200" disabled={save.isPending}>
        <div>
          <label htmlFor="target">Endpoint URL</label>
          <input
            autoFocus
            id="target"
            name="url"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://api.example.com/health"
            defaultValue={draft?.url}
            maxLength={2048}
            required
            aria-describedby="target-help"
          />
          <small id="target-help">
            Use a public HTTP or HTTPS endpoint. Omit query strings, fragments and secrets.
            {isAdmin &&
              draft?.state === 'ACTIVE' &&
              ' Changing the URL stops scheduling until you activate the new target.'}
            {!isAdmin &&
              draft?.verified &&
              ' Changing the URL stops scheduling and requires verification again.'}
          </small>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="interval">Check interval</label>
            <select
              id="interval"
              name="intervalSec"
              defaultValue={draft?.intervalSec ?? monitorIntervalsSec[0]}
            >
              {monitorIntervalsSec.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds / 60} minutes
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="expected">Expected status</label>
            <input
              id="expected"
              name="expectedStatus"
              type="number"
              min={200}
              max={599}
              required
              defaultValue={draft?.expectedStatus ?? 200}
            />
          </div>
        </div>
        <div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-indigo-600"
              checked={hasAssertion}
              onChange={(e) => setHasAssertion(e.target.checked)}
            />
            Check a JSON field
          </label>
          {hasAssertion && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="path">Field path</label>
                <input
                  name="path"
                  id="path"
                  type="text"
                  required
                  placeholder="service.ready"
                  defaultValue={rule?.path}
                  autoComplete="off"
                />
              </div>
              <div>
                <label htmlFor="kind">Value type</label>
                <select id="kind" value={valueType} onChange={(e) => setValueType(e.target.value)}>
                  <option value="boolean">Boolean</option>
                  <option value="number">Number</option>
                  <option value="string">String</option>
                </select>
              </div>
              <div>
                <label htmlFor="equals">Equals</label>
                {valueType === 'boolean' ? (
                  <select
                    id="equals"
                    name="equals"
                    defaultValue={typeof rule?.equals === 'boolean' ? String(rule.equals) : 'true'}
                  >
                    <option>true</option>
                    <option>false</option>
                  </select>
                ) : (
                  <input
                    key={valueType}
                    id="equals"
                    name="equals"
                    type={valueType === 'number' ? 'number' : 'text'}
                    required={valueType === 'number'}
                    step="any"
                    maxLength={128}
                    defaultValue={
                      rule && typeof rule.equals === valueType ? String(rule.equals) : ''
                    }
                    autoComplete="off"
                  />
                )}
              </div>
            </div>
          )}
          {hasAssertion && (
            <small>
              Use up to five field names separated by dots. Keep secrets out of the expected value.
            </small>
          )}
          {hasAssertion && (
            <details className="mt-4 rounded-lg bg-slate-50 p-4">
              <summary className="cursor-pointer font-medium text-indigo-700">
                Test with sample JSON
              </summary>
              <label htmlFor="sample" className="mt-3 block">
                Sample response body
              </label>
              <textarea
                ref={sample}
                id="sample"
                rows={3}
                maxLength={65536}
                spellCheck={false}
                className="mt-2 block w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-sm"
                placeholder={'{"service":{"ready":true}}'}
              />
              <small>This checks only the JSON field. The sample stays in this tab.</small>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="secondary"
                  onClick={(e) => testRule(e.currentTarget.form)}
                >
                  Test field
                </button>
                <span role="status">{preview}</span>
              </div>
            </details>
          )}
        </div>
        {error && (
          <span role="alert" className="text-red-700">
            {error}
          </span>
        )}
        {save.error && <Failure error={save.error} />}
      </fieldset>
      <div className="actions">
        <button type="button" className="secondary" onClick={close} disabled={save.isPending}>
          Cancel
        </button>
        <button className="primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : saveLabel}
        </button>
      </div>
    </form>
  );
}
