export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const error = Object.assign(
      new Error(`HTTP ${res.status}: ${res.statusText}`),
      { status: res.status }
    );
    throw error;
  }
  return res.json();
};

export default fetcher;
