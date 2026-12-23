/** @type {import('next').NextConfig} */
const dynamicDevOrigins = [
  '**.run.app',
  '**.googleusercontent.com',
  '**.google.com',
  'localhost',
  '127.0.0.1',
];

if (process.env.APP_URL) {
  try {
    const parsed = new URL(process.env.APP_URL);
    if (parsed.hostname && !dynamicDevOrigins.includes(parsed.hostname)) {
      dynamicDevOrigins.push(parsed.hostname);
    }
  } catch {
    // ignore malformed APP_URL
  }
}

const nextConfig = {
  allowedDevOrigins: dynamicDevOrigins,
  serverExternalPackages: ['pg', 'firebase-admin'],
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      '',
  },
};

export default nextConfig;
