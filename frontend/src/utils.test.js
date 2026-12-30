import { resolveSocketUrl } from './utils';

test('uses the Render origin for Socket.IO when the API base is the Vercel /api proxy', () => {
  expect(resolveSocketUrl('', '/api')).toBe('https://fitnfoodproject.onrender.com');
});

test('prefers an explicit Socket.IO URL over the API base', () => {
  expect(resolveSocketUrl('https://socket.example.com', '/api')).toBe('https://socket.example.com');
});

test('derives Socket.IO origin from an absolute API URL', () => {
  expect(resolveSocketUrl('', 'https://api.example.com/api')).toBe('https://api.example.com');
});

test('leaves Socket.IO unconfigured when no socket or API URL is set', () => {
  expect(resolveSocketUrl('', '')).toBe('');
});
