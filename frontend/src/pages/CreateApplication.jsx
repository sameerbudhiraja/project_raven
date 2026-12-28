import { useSubmissionKey } from '../api/useSubmissionKey.js';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { Braces, FlaskConical, Globe2 } from 'lucide-react';
import { createApplication, environment } from '../../../shared/schemas/application.schema.js';
import { Failure } from '../components/common.jsx';

const icons = { development: Braces, staging: FlaskConical, production: Globe2 };
export function CreateApplication({ api, user }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [serviceName, setServiceName] = useState('');
  const [selectedEnvironment, setEnvironment] = useState('development');
  const [isInvalid, setInvalid] = useState(false);
  const getSubmissionKey = useSubmissionKey();
  const create = useMutation({
    mutationFn: (input) => api.create(input, getSubmissionKey(input)),
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: [user.id, 'apps'] });
      navigate('/apps/' + id, { replace: true });
    },
  });
  return (
    <div className="form-width">
      <div className="heading">
        <div>
          <h1>New application</h1>
          <p>Each application represents one service in one environment.</p>
        </div>
      </div>
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          const input = createApplication.safeParse({
            serviceName,
            environment: selectedEnvironment,
          });
          setInvalid(!input.success);
          if (input.success) create.mutate(input.data);
        }}
      >
        <fieldset disabled={create.isPending} className="fields">
          <div>
            <label htmlFor="service">Service name</label>
            <input
              autoFocus
              type="text"
              id="service"
              placeholder="checkout-api"
              maxLength={64}
              autoComplete="off"
              spellCheck="false"
              aria-invalid={isInvalid}
              aria-describedby="slug-help"
              value={serviceName}
              onChange={(event) => {
                setServiceName(event.target.value);
                setInvalid(false);
                create.reset();
              }}
            />
            <small id="slug-help" className={isInvalid ? 'text-red-700' : ''}>
              Use 1–64 lowercase letters or numbers, separated by single hyphens.
            </small>
          </div>
          <fieldset>
            <legend>Environment</legend>
            <div className="tiles">
              {environment.options.map((value) => {
                const Icon = icons[value];
                return (
                  <label className="tile" key={value}>
                    <Icon />
                    <input
                      type="radio"
                      name="environment"
                      value={value}
                      checked={selectedEnvironment === value}
                      onChange={() => {
                        setEnvironment(value);
                        create.reset();
                      }}
                    />
                    {value}
                  </label>
                );
              })}
            </div>
            <small>The service name and environment are permanent.</small>
          </fieldset>
          {create.error && <Failure error={create.error} />}
        </fieldset>
        <div className="actions">
          <Link className="secondary" to="/apps">
            Cancel
          </Link>
          <button className="primary" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create application'}
          </button>
        </div>
      </form>
    </div>
  );
}
