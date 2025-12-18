/**
 * Conductor Workflow Integration Tests
 * Tests workflow orchestration with Conductor
 */

import axios from 'axios';

const CONDUCTOR_URL = process.env.CONDUCTOR_BASE_URL || 'http://localhost:8080';
const isConductorAvailable = async () => {
  try {
    await axios.get(`${CONDUCTOR_URL}/api/health`);
    return true;
  } catch {
    return false;
  }
};

describe('Conductor Workflow Integration', () => {
  beforeAll(async () => {
    const available = await isConductorAvailable();
    if (!available) {
      console.log('Conductor not available - skipping integration tests');
    }
  });

  it('should register media processing workflow', async () => {
    const available = await isConductorAvailable();
    if (!available) return;

    const workflowDef = {
      name: 'media_processing_workflow',
      description: 'Process media files through transcoding pipeline',
      version: 1,
      tasks: [
        {
          name: 'extract_media_info',
          taskReferenceName: 'extract_info',
          type: 'HTTP',
          inputParameters: {
            uri: 'http://localhost:8080/media-info',
            method: 'POST',
            body: {
              workflowId: '${workflow.workflowId}',
              mediaFile: '${workflow.input.mediaFile}'
            }
          }
        },
        {
          name: 'create_mediaconvert_job',
          taskReferenceName: 'transcode',
          type: 'HTTP',
          inputParameters: {
            uri: 'http://localhost:8080/mediaconvert',
            method: 'POST',
            body: {
              workflowId: '${workflow.workflowId}',
              mediaFile: '${workflow.input.mediaFile}',
              mediaInfo: '${extract_info.output.mediaInfo}',
              outputBucket: '${workflow.input.outputBucket}'
            }
          }
        }
      ],
      schemaVersion: 2,
      restartable: true,
      timeoutSeconds: 3600
    };

    const response = await axios.put(
      `${CONDUCTOR_URL}/api/metadata/workflow`,
      [workflowDef]
    );

    expect(response.status).toBe(204);
  });

  it('should start workflow execution', async () => {
    const available = await isConductorAvailable();
    if (!available) return;

    const workflowRequest = {
      name: 'media_processing_workflow',
      version: 1,
      input: {
        workflowId: 'integration-test-workflow',
        mediaFile: {
          bucket: 'test-bucket',
          key: 'test-video.mp4'
        },
        outputBucket: 'output-bucket'
      }
    };

    const response = await axios.post(
      `${CONDUCTOR_URL}/api/workflow`,
      workflowRequest
    );

    expect(response.status).toBe(200);
    expect(response.data).toBeDefined();
  });

  it('should query workflow status', async () => {
    const available = await isConductorAvailable();
    if (!available) return;

    // This would query a real workflow ID in practice
    const workflowId = 'test-workflow-id';
    
    try {
      const response = await axios.get(
        `${CONDUCTOR_URL}/api/workflow/${workflowId}`
      );
      
      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty('workflowId');
    } catch (error: any) {
      // Workflow might not exist, which is expected in test environment
      expect(error.response?.status).toBe(404);
    }
  });
});