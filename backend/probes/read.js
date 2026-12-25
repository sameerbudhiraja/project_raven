import http from 'node:http';
import https from 'node:https';
import { outbound, unsafe } from './network.js';

// The outbound process receives a numeric destination, never a custom
// resolver, authentication headers, port, HTTP method or proxy settings.
export function read(input, signal) {
  const { url, address, limit } = outbound.parse(input);
  const target = new URL(url);
  const isHttps = target.protocol === 'https:';
  return new Promise((resolve, reject) => {
    const request = (isHttps ? https : http).request(
      {
        hostname: address,
        port: isHttps ? 443 : 80,
        path: target.pathname,
        agent: false,
        signal,
        servername: target.hostname,
        rejectUnauthorized: true,
        headers: {
          Host: target.hostname,
          'Accept-Encoding': 'identity',
          'User-Agent': 'Raven/1.0',
        },
        maxHeaderSize: 16384,
      },
      (res) => {
        const status = res.statusCode;
        const chunks = [];
        let bytes = 0;
        res.on('error', reject);
        function stop(error) {
          resolve({ status, body: '', error });
          res.destroy();
        }
        if ((res.headers['content-encoding'] ?? 'identity').toLowerCase() !== 'identity')
          return stop('ENCODING');
        if (Number(res.headers['content-length']) > limit) return stop('BODY_TOO_LARGE');
        res.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > limit) return stop('BODY_TOO_LARGE');
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (!res.complete) return reject(new Error('Incomplete response'));
          resolve({ status, body: Buffer.concat(chunks).toString('utf8') });
        });
      },
    );
    request.on('error', reject);
    request.once('socket', (socket) => {
      const timer = setTimeout(() => request.destroy(new Error('Connect timeout')), 3000);
      socket.once('close', () => clearTimeout(timer));
      socket.once(isHttps ? 'secureConnect' : 'connect', () => {
        clearTimeout(timer);
        if (socket.remoteAddress !== address) return request.destroy(unsafe());
        request.end();
      });
    });
  });
}
