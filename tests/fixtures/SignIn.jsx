import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from '../../frontend/src/App.jsx';
import '../../frontend/src/styles.css';

function Fixture() {
  const [active, setActive] = useState(false);
  if (!active) return <button onClick={() => setActive(true)}>Sign in as test owner</button>;
  return (
    <App
      subject="user_raven_browser"
      getToken={async () => Reflect.get(window, 'fixtureToken')}
      account={<button onClick={() => setActive(false)}>Exit</button>}
    />
  );
}
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Fixture />
  </BrowserRouter>,
);
