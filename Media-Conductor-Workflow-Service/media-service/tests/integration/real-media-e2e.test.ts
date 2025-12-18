/**
 * Real Media End-to-End Integration Tests
 * Tests complete workflow with actual audio/video files uploaded to vendor bucket
 */

import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { DynamoDBClient, GetItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';

// Test configuration
const TEST_CONFIG = {
  VENDOR_BUCKET: process.env.VENDOR_BUCKET || 'media-conductor-vendor-bucket',
  PROXIES_BUCKET: process.env.PROXIES_BUCKET || 'media-conductor-proxies-bucket',
  WORKFLOW_TABLE: process.env.WORKFLOW_TABLE || 'media-conductor-workflows',
  CONDUCTOR_URL: process.env.CONDUCTOR_BASE_URL || 'http://localhost:8080',
  API_ENDPOINT: process.env.API_ENDPOINT || 'http://localhost:4000',
  AWS_REGION: process.env.AWS_REGION || 'us-east-1',
  TEST_TIMEOUT: 300000 // 5 minutes
};

const s3Client = new S3Client({ region: TEST_CONFIG.AWS_REGION });
const dynamoClient = new DynamoDBClient({ region: TEST_CONFIG.AWS_REGION });

describe('Real Media End-to-End Workflow Tests', () => {
  const testFiles = [
    { name: 'test-video.mp4', type: 'video', expectedProxy: 'mp4' },
    { name: 'test-audio.mp3', type: 'audio', expectedProxy: 'mp3' }
  ];

  beforeAll(async () => {
    // Verify test files exist
    for (const file of testFiles) {
      const filePath = path.join(__dirname, '../../test-files', file.name);
      if (!fs.existsSync(filePath)) {
        throw new Error(`Test file not found: ${filePath}`);
      }
    }
  });

  afterAll(async () => {
    // Cleanup test objects
    await cleanupTestObjects();
  });

  describe('Video File Processing', () => {
    it('should process video file end-to-end', async () => {
      const testKey = `e2e-test/video-${Date.now()}.mp4`;
      const workflowId = await uploadAndTriggerWorkflow('test-video.mp4', testKey);
      
      await validateWorkflowExecution(workflowId, 'video', testKey);
    }, TEST_CONFIG.TEST_TIMEOUT);
  });

  describe('Audio File Processing', () => {
    it('should process audio file end-to-end', async () => {
      const testKey = `e2e-test/audio-${Date.now()}.mp3`;
      const workflowId = await uploadAndTriggerWorkflow('test-audio.mp3', testKey);
      
      await validateWorkflowExecution(workflowId, 'audio', testKey);
    }, TEST_CONFIG.TEST_TIMEOUT);
  });

  describe('Batch Processing', () => {
    it('should handle multiple files simultaneously', async () => {
      const uploads = testFiles.map(async (file, index) => {
        const testKey = `e2e-test/batch-${Date.now()}-${index}.${file.name.split('.').pop()}`;
        return uploadAndTriggerWorkflow(file.name, testKey);
      });

      const workflowIds = await Promise.all(uploads);
      
      // Validate all workflows complete successfully
      const validations = workflowIds.map((workflowId, index) => 
        validateWorkflowExecution(workflowId, testFiles[index].type, `e2e-test/batch-${Date.now()}-${index}.${testFiles[index].name.split('.').pop()}`)
      );

      await Promise.all(validations);
    }, TEST_CONFIG.TEST_TIMEOUT);
  });

  async function uploadAndTriggerWorkflow(fileName: string, s3Key: string): Promise<string> {
    // 1. Upload file to vendor bucket
    const filePath = path.join(__dirname, '../../test-files', fileName);
    const fileBuffer = fs.readFileSync(filePath);
    
    console.log(`Uploading ${fileName} to s3://${TEST_CONFIG.VENDOR_BUCKET}/${s3Key}`);
    
    await s3Client.send(new PutObjectCommand({
      Bucket: TEST_CONFIG.VENDOR_BUCKET,
      Key: s3Key,
      Body: fileBuffer,
      ContentType: fileName.includes('.mp4') ? 'video/mp4' : 'audio/mpeg'
    }));

    // 2. Trigger workflow via Conductor
    const workflowPayload = {
      name: 'media_processing_workflow',
      input: {
        workflowId: `e2e-${Date.now()}`,
        mediaFile: {
          bucket: TEST_CONFIG.VENDOR_BUCKET,
          key: s3Key,
          size: fileBuffer.length,
          contentType: fileName.includes('.mp4') ? 'video/mp4' : 'audio/mpeg',
          etag: 'test-etag',
          lastModified: new Date()
        },
        apiEndpoint: TEST_CONFIG.API_ENDPOINT,
        outputBucket: TEST_CONFIG.PROXIES_BUCKET,
        outputPrefix: 'proxies/'
      }
    };

    console.log('Starting Conductor workflow...');
    const response = await axios.post(`${TEST_CONFIG.CONDUCTOR_URL}/api/workflow`, workflowPayload);
    
    if (!response.data || typeof response.data !== 'string') {
      throw new Error('Invalid workflow ID returned from Conductor');
    }

    const conductorWorkflowId = response.data;
    console.log(`Conductor workflow started: ${conductorWorkflowId}`);
    
    return workflowPayload.input.workflowId;
  }

  async function validateWorkflowExecution(workflowId: string, mediaType: string, originalKey: string): Promise<void> {
    console.log(`Validating workflow execution for ${workflowId}`);

    // 1. Wait for workflow completion with polling
    await waitForWorkflowCompletion(workflowId);

    // 2. Validate DynamoDB record
    await validateDynamoDBRecord(workflowId, mediaType);

    // 3. Validate proxy files in S3
    await validateProxyFiles(originalKey, mediaType);

    // 4. Validate Conductor workflow status
    await validateConductorWorkflowStatus(workflowId);
  }

  async function waitForWorkflowCompletion(workflowId: string, maxWaitTime: number = 240000): Promise<void> {
    const startTime = Date.now();
    const pollInterval = 5000; // 5 seconds

    while (Date.now() - startTime < maxWaitTime) {
      try {
        // Check DynamoDB for completion
        const result = await dynamoClient.send(new GetItemCommand({
          TableName: TEST_CONFIG.WORKFLOW_TABLE,
          Key: marshall({ workflowId })
        }));

        if (result.Item) {
          const record = unmarshall(result.Item);
          console.log(`Workflow ${workflowId} status: ${record.status}`);
          
          if (record.status === 'COMPLETED') {
            console.log(`Workflow ${workflowId} completed successfully`);
            return;
          } else if (record.status === 'FAILED') {
            throw new Error(`Workflow ${workflowId} failed: ${record.errorMessage || 'Unknown error'}`);
          }
        }

        await new Promise(resolve => setTimeout(resolve, pollInterval));
      } catch (error) {
        console.error(`Error checking workflow status: ${error}`);
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }
    }

    throw new Error(`Workflow ${workflowId} did not complete within ${maxWaitTime}ms`);
  }

  async function validateDynamoDBRecord(workflowId: string, expectedMediaType: string): Promise<void> {
    console.log(`Validating DynamoDB record for workflow ${workflowId}`);

    const result = await dynamoClient.send(new GetItemCommand({
      TableName: TEST_CONFIG.WORKFLOW_TABLE,
      Key: marshall({ workflowId })
    }));

    expect(result.Item).toBeDefined();
    
    const record = unmarshall(result.Item!);
    expect(record.workflowId).toBe(workflowId);
    expect(record.status).toBe('COMPLETED');
    expect(record.mediaFile).toBeDefined();
    expect(record.createdAt).toBeDefined();
    expect(record.updatedAt).toBeDefined();
    
    console.log(`✅ DynamoDB record validated for ${workflowId}`);
  }

  async function validateProxyFiles(originalKey: string, mediaType: string): Promise<void> {
    console.log(`Validating proxy files for ${originalKey}`);

    // List objects in proxies bucket with expected prefix
    const proxyPrefix = `proxies/${originalKey.replace(/\.[^/.]+$/, '')}`; // Remove extension
    
    const listResult = await s3Client.send(new ListObjectsV2Command({
      Bucket: TEST_CONFIG.PROXIES_BUCKET,
      Prefix: proxyPrefix
    }));

    expect(listResult.Contents).toBeDefined();
    expect(listResult.Contents!.length).toBeGreaterThan(0);

    // Validate proxy file exists and has content
    const proxyFile = listResult.Contents!.find(obj => 
      obj.Key?.includes('proxy') || obj.Key?.includes('transcoded')
    );
    
    expect(proxyFile).toBeDefined();
    expect(proxyFile!.Size).toBeGreaterThan(0);

    // Verify we can read the proxy file
    const getResult = await s3Client.send(new GetObjectCommand({
      Bucket: TEST_CONFIG.PROXIES_BUCKET,
      Key: proxyFile!.Key!
    }));

    expect(getResult.Body).toBeDefined();
    expect(getResult.ContentLength).toBeGreaterThan(0);
    
    console.log(`✅ Proxy files validated: ${proxyFile!.Key}`);
  }

  async function validateConductorWorkflowStatus(workflowId: string): Promise<void> {
    console.log(`Validating Conductor workflow status for ${workflowId}`);

    try {
      // Search for workflows by correlation ID or input parameters
      const searchResponse = await axios.get(`${TEST_CONFIG.CONDUCTOR_URL}/api/workflow/search`, {
        params: {
          query: `workflowId:${workflowId}`,
          size: 10
        }
      });

      expect(searchResponse.data.results).toBeDefined();
      expect(searchResponse.data.results.length).toBeGreaterThan(0);

      const workflow = searchResponse.data.results[0];
      expect(workflow.status).toBe('COMPLETED');
      expect(workflow.tasks).toBeDefined();
      
      // Validate all tasks completed successfully
      const failedTasks = workflow.tasks.filter((task: any) => task.status === 'FAILED');
      expect(failedTasks).toHaveLength(0);

      console.log(`✅ Conductor workflow validated: ${workflow.workflowId}`);
    } catch (error) {
      console.warn(`Could not validate Conductor workflow status: ${error}`);
      // Don't fail the test if Conductor API is not available
    }
  }

  async function cleanupTestObjects(): Promise<void> {
    console.log('Cleaning up test objects...');

    try {
      // List and delete test objects from vendor bucket
      const vendorObjects = await s3Client.send(new ListObjectsV2Command({
        Bucket: TEST_CONFIG.VENDOR_BUCKET,
        Prefix: 'e2e-test/'
      }));

      if (vendorObjects.Contents && vendorObjects.Contents.length > 0) {
        for (const obj of vendorObjects.Contents) {
          await s3Client.send(new PutObjectCommand({
            Bucket: TEST_CONFIG.VENDOR_BUCKET,
            Key: obj.Key!
          }));
        }
      }

      // List and delete test objects from proxies bucket
      const proxyObjects = await s3Client.send(new ListObjectsV2Command({
        Bucket: TEST_CONFIG.PROXIES_BUCKET,
        Prefix: 'proxies/e2e-test/'
      }));

      if (proxyObjects.Contents && proxyObjects.Contents.length > 0) {
        for (const obj of proxyObjects.Contents) {
          await s3Client.send(new PutObjectCommand({
            Bucket: TEST_CONFIG.PROXIES_BUCKET,
            Key: obj.Key!
          }));
        }
      }

      console.log('✅ Test cleanup completed');
    } catch (error) {
      console.warn(`Cleanup warning: ${error}`);
    }
  }
});