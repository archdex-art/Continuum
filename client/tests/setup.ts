// Global test setup.
// Provide required environment variables so modules that validate on import
// (encryption key, engine URL, service token) do not throw during the test run.
process.env.ENCRYPTION_KEY = 'test-key-exactly-32-bytes-long!!'; // 32 chars
process.env.ENGINE_URL = 'http://localhost:8000';
process.env.ENGINE_SERVICE_TOKEN = 'test-service-token';
