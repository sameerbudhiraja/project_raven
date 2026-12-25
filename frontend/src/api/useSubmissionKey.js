import { useRef } from 'react';

// Reuse the key only when retrying the same normalized form submission.
export function useSubmissionKey() {
  const lastSubmission = useRef(null);
  return (input) => {
    const fingerprint = JSON.stringify(input);
    if (lastSubmission.current?.fingerprint !== fingerprint) {
      lastSubmission.current = { fingerprint, key: crypto.randomUUID() };
    }
    return lastSubmission.current.key;
  };
}
