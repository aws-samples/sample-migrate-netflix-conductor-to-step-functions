/**
 * Response Helper Utilities
 * Standardized API Gateway response formatting
 */

export interface ConductorResponse {
  status: 'COMPLETED' | 'FAILED';
  reasonForIncompletion?: string;
  outputData?: any;
}

export const createSuccessResponse = (outputData: any) => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    status: 'COMPLETED',
    outputData
  })
});

export const createErrorResponse = (statusCode: number, error: string | Error, outputData?: any) => ({
  statusCode,
  body: JSON.stringify({
    status: 'FAILED',
    reasonForIncompletion: error instanceof Error ? error.message : error,
    outputData: {
      error: error instanceof Error ? error.message : 'Unknown error',
      ...outputData
    }
  })
});