export function testUrl() {
  const url = new URL(
    process.env.TEST_DATABASE_URL ?? 'postgresql://raven:raven_local@127.0.0.1:54329/raven_test',
  );
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/raven_test' ||
    url.search
  )
    throw new Error('Tests require a local raven_test database.');
  return url.toString();
}
