import { ClerkProvider, SignIn, SignUp, UserButton, useAuth } from '@clerk/react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router';
import { App } from './App.jsx';
import { Brand, Loading } from './components/common.jsx';
import './styles.css';

function Session() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  if (!isLoaded) return <Loading />;
  if (isSignedIn) return <App subject={userId} getToken={getToken} account={<UserButton />} />;
  return (
    <main className="auth">
      <Brand />
      <Routes>
        <Route
          path="/sign-in/*"
          element={
            <SignIn
              routing="path"
              path="/sign-in"
              signUpUrl="/sign-up"
              fallbackRedirectUrl="/apps"
            />
          }
        />
        <Route
          path="/sign-up/*"
          element={
            <SignUp
              routing="path"
              path="/sign-up"
              signInUrl="/sign-in"
              fallbackRedirectUrl="/apps"
            />
          }
        />
        <Route path="*" element={<Navigate replace to="/sign-in" />} />
      </Routes>
    </main>
  );
}
async function loadPublishableKey() {
  const key = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  if (key || import.meta.env.DEV) return key;

  // The same container image can use a different public key in each environment.
  try {
    const response = await fetch('/config.json', { cache: 'no-store' });
    if (!response.ok) {
      console.error('Could not load frontend configuration', response.status);
      return;
    }
    const config = await response.json();
    if (typeof config.clerkPublishableKey === 'string') return config.clerkPublishableKey;
  } catch {
    console.error('Could not read frontend configuration. Check /config.json.');
  }
}

const key = await loadPublishableKey();
createRoot(document.getElementById('root')).render(
  key && /^pk_(test|live)_\S+$/.test(key) ? (
    <ClerkProvider publishableKey={key} afterSignOutUrl="/sign-in">
      <BrowserRouter>
        <Session />
      </BrowserRouter>
    </ClerkProvider>
  ) : (
    <main className="auth">
      <Brand />
      <p role="alert">Set CLERK_PUBLISHABLE_KEY and restart the frontend.</p>
    </main>
  ),
);
