/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The preview gateway forwards this sandbox through *.space-z.ai origins.
  // A bare "*" is NOT matched by Next.js; list the wildcard pattern and the
  // exact preview origin so /_next/* assets are served through the gateway.
  allowedDevOrigins: [
    "*.space-z.ai",
    "preview-chat-34ba6a1c-4883-41ae-963b-6375a5fb883e.space-z.ai",
  ],
};

export default nextConfig;
