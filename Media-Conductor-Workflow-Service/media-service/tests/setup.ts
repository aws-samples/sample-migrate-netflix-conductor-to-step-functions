/**
 * Jest Test Setup
 * Global test configuration and mocks
 */

// Mock UUID generation for consistent testing
jest.mock('uuid', () => ({
  v4: jest.fn(() => 'test-uuid-12345')
}));

// Global test environment setup
beforeEach(() => {
  // Clear all environment variables before each test
  delete process.env.CONDUCTOR_BASE_URL;
  delete process.env.WORKFLOW_TABLE;
  delete process.env.OUTPUT_BUCKET;
  delete process.env.MEDIACONVERT_ROLE;
  delete process.env.MEDIACONVERT_QUEUE;
  delete process.env.EVENT_BUS_NAME;
  delete process.env.AWS_REGION;
  
  // Set default test environment variables
  process.env.AWS_REGION = 'us-east-1';
  process.env.NODE_ENV = 'test';
  process.env.WORKFLOW_TABLE = 'workflows';
  process.env.OUTPUT_BUCKET = 'test-output-bucket';
  process.env.CONDUCTOR_BASE_URL = 'http://localhost:5000';
  process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
  process.env.MEDIACONVERT_QUEUE = 'arn:aws:mediaconvert:us-east-1:123456789012:queues/Default';
  process.env.EVENT_BUS_NAME = 'media-conductor-events';
});

// Global error handling for unhandled promises
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Suppress console.log in tests unless explicitly needed
const originalConsoleLog = console.log;
const originalConsoleError = console.error;

beforeAll(() => {
  console.log = jest.fn();
  console.error = jest.fn();
});

afterAll(() => {
  console.log = originalConsoleLog;
  console.error = originalConsoleError;
});