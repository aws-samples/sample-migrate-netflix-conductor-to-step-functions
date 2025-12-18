/**
 * Unit Tests for Type Definitions
 */

import { 
  MediaFile, 
  MediaInfo, 
  WorkflowInput, 
  MediaConvertJobSettings,
  ConductorTask,
  ConductorWorkflow,
  S3Event,
  DynamoDBWorkflowRecord
} from '../../src/types/workflow';

describe('Type Definitions', () => {
  describe('MediaFile', () => {
    it('should create valid MediaFile object', () => {
      const mediaFile: MediaFile = {
        bucket: 'test-bucket',
        key: 'video/test.mp4',
        size: 1024000,
        contentType: 'video/mp4',
        etag: 'abc123',
        lastModified: new Date('2023-01-01T00:00:00Z')
      };

      expect(mediaFile.bucket).toBe('test-bucket');
      expect(mediaFile.key).toBe('video/test.mp4');
      expect(mediaFile.size).toBe(1024000);
      expect(mediaFile.contentType).toBe('video/mp4');
      expect(mediaFile.etag).toBe('abc123');
      expect(mediaFile.lastModified).toBeInstanceOf(Date);
    });
  });

  describe('MediaInfo', () => {
    it('should create valid video MediaInfo object', () => {
      const mediaInfo: MediaInfo = {
        type: 'video',
        duration: 120,
        width: 1920,
        height: 1080,
        bitrate: 5000000,
        codec: 'h264',
        frameRate: 29.97,
        audioChannels: 2,
        audioSampleRate: 48000
      };

      expect(mediaInfo.type).toBe('video');
      expect(mediaInfo.duration).toBe(120);
      expect(mediaInfo.width).toBe(1920);
      expect(mediaInfo.height).toBe(1080);
    });

    it('should create valid audio MediaInfo object', () => {
      const mediaInfo: MediaInfo = {
        type: 'audio',
        duration: 180,
        bitrate: 320000,
        codec: 'mp3',
        audioChannels: 2,
        audioSampleRate: 44100
      };

      expect(mediaInfo.type).toBe('audio');
      expect(mediaInfo.duration).toBe(180);
      expect(mediaInfo.audioChannels).toBe(2);
    });

    it('should create minimal unknown MediaInfo object', () => {
      const mediaInfo: MediaInfo = {
        type: 'unknown'
      };

      expect(mediaInfo.type).toBe('unknown');
      expect(mediaInfo.duration).toBeUndefined();
      expect(mediaInfo.width).toBeUndefined();
    });
  });

  describe('WorkflowInput', () => {
    it('should create valid WorkflowInput object', () => {
      const workflowInput: WorkflowInput = {
        workflowId: 'workflow-123',
        correlationId: 'corr-123',
        mediaFile: {
          bucket: 'test-bucket',
          key: 'test.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date()
        },
        requestedBy: 'user@example.com',
        priority: 'high',
        outputBucket: 'output-bucket',
        outputPrefix: 'processed/',
        notificationTopic: 'arn:aws:sns:us-east-1:123456789012:notifications'
      };

      expect(workflowInput.workflowId).toBe('workflow-123');
      expect(workflowInput.priority).toBe('high');
      expect(workflowInput.notificationTopic).toBeDefined();
    });

    it('should create WorkflowInput without optional fields', () => {
      const workflowInput: WorkflowInput = {
        workflowId: 'workflow-123',
        correlationId: 'corr-123',
        mediaFile: {
          bucket: 'test-bucket',
          key: 'test.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date()
        },
        requestedBy: 'user@example.com',
        priority: 'normal',
        outputBucket: 'output-bucket',
        outputPrefix: 'processed/'
      };

      expect(workflowInput.notificationTopic).toBeUndefined();
    });
  });

  describe('MediaConvertJobSettings', () => {
    it('should create valid MediaConvertJobSettings object', () => {
      const jobSettings: MediaConvertJobSettings = {
        role: 'arn:aws:iam::123456789012:role/MediaConvertRole',
        settings: {
          inputs: [{
            fileInput: 's3://bucket/input.mp4',
            audioSelectors: {
              'Audio Selector 1': { defaultSelection: 'DEFAULT' }
            },
            videoSelector: { colorSpace: 'FOLLOW' }
          }],
          outputGroups: [{
            name: 'File Group',
            outputGroupSettings: {
              type: 'FILE_GROUP_SETTINGS',
              fileGroupSettings: {
                destination: 's3://bucket/output/'
              }
            },
            outputs: [{
              nameModifier: '_proxy',
              videoDescription: { width: 854, height: 480 },
              audioDescriptions: [{ audioTypeControl: 'FOLLOW_INPUT' }],
              containerSettings: { container: 'MP4' }
            }]
          }]
        },
        queue: 'test-queue',
        userMetadata: {
          workflowId: 'workflow-123',
          mediaType: 'video'
        }
      };

      expect(jobSettings.role).toContain('MediaConvertRole');
      expect(jobSettings.settings.inputs).toHaveLength(1);
      expect(jobSettings.settings.outputGroups).toHaveLength(1);
      expect(jobSettings.queue).toBe('test-queue');
      expect(jobSettings.userMetadata?.workflowId).toBe('workflow-123');
    });
  });

  describe('ConductorTask', () => {
    it('should create valid HTTP ConductorTask', () => {
      const task: ConductorTask = {
        name: 'media_info_task',
        taskReferenceName: 'extract_media_info',
        type: 'HTTP',
        inputParameters: {
          uri: 'https://api.example.com/media-info',
          method: 'POST',
          body: { workflowId: '${workflow.input.workflowId}' }
        },
        optional: false,
        startDelay: 0,
        retryCount: 3,
        timeoutSeconds: 300
      };

      expect(task.type).toBe('HTTP');
      expect(task.retryCount).toBe(3);
      expect(task.optional).toBe(false);
    });

    it('should create valid LAMBDA ConductorTask', () => {
      const task: ConductorTask = {
        name: 'mediaconvert_task',
        taskReferenceName: 'process_media',
        type: 'LAMBDA',
        inputParameters: {
          lambdaValue: 'arn:aws:lambda:us-east-1:123456789012:function:mediaconvert-task'
        }
      };

      expect(task.type).toBe('LAMBDA');
      expect(task.retryCount).toBeUndefined();
      expect(task.optional).toBeUndefined();
    });
  });

  describe('ConductorWorkflow', () => {
    it('should create valid ConductorWorkflow', () => {
      const workflow: ConductorWorkflow = {
        name: 'media_processing_workflow',
        description: 'Process media files through transcoding pipeline',
        version: 1,
        tasks: [
          {
            name: 'media_info_task',
            taskReferenceName: 'extract_info',
            type: 'HTTP',
            inputParameters: {}
          },
          {
            name: 'mediaconvert_task',
            taskReferenceName: 'transcode',
            type: 'LAMBDA',
            inputParameters: {}
          }
        ],
        inputParameters: ['workflowId', 's3Bucket', 's3Key'],
        outputParameters: {
          jobId: '${transcode.output.jobId}',
          outputLocation: '${transcode.output.outputLocation}'
        },
        failureWorkflow: 'media_processing_failure_workflow',
        schemaVersion: 2,
        restartable: true,
        workflowStatusListenerEnabled: true,
        timeoutPolicy: 'TIME_OUT_WF',
        timeoutSeconds: 3600
      };

      expect(workflow.name).toBe('media_processing_workflow');
      expect(workflow.tasks).toHaveLength(2);
      expect(workflow.inputParameters).toContain('workflowId');
      expect(workflow.timeoutPolicy).toBe('TIME_OUT_WF');
    });
  });

  describe('S3Event', () => {
    it('should create valid S3Event object', () => {
      const s3Event: S3Event = {
        eventVersion: '2.1',
        eventSource: 'aws:s3',
        awsRegion: 'us-east-1',
        eventTime: '2023-01-01T00:00:00.000Z',
        eventName: 'ObjectCreated:Put',
        s3: {
          bucket: {
            name: 'test-media-bucket'
          },
          object: {
            key: 'input/test-video.mp4',
            size: 1024000,
            eTag: 'abc123'
          }
        }
      };

      expect(s3Event.eventSource).toBe('aws:s3');
      expect(s3Event.s3.bucket.name).toBe('test-media-bucket');
      expect(s3Event.s3.object.key).toBe('input/test-video.mp4');
    });
  });

  describe('DynamoDBWorkflowRecord', () => {
    it('should create valid DynamoDBWorkflowRecord', () => {
      const record: DynamoDBWorkflowRecord = {
        workflowId: 'workflow-123',
        status: 'RUNNING',
        createdAt: '2023-01-01T00:00:00Z',
        updatedAt: '2023-01-01T00:05:00Z',
        mediaFile: {
          bucket: 'test-bucket',
          key: 'test.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date()
        },
        mediaInfo: {
          type: 'video',
          duration: 120,
          width: 1920,
          height: 1080
        },
        jobId: 'mediaconvert-job-123',
        outputFiles: ['s3://output-bucket/processed/test_proxy.mp4'],
        errorDetails: undefined,
        ttl: Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60)
      };

      expect(record.workflowId).toBe('workflow-123');
      expect(record.status).toBe('RUNNING');
      expect(record.mediaInfo?.type).toBe('video');
      expect(record.outputFiles).toHaveLength(1);
      expect(record.ttl).toBeGreaterThan(0);
    });

    it('should create minimal DynamoDBWorkflowRecord', () => {
      const record: DynamoDBWorkflowRecord = {
        workflowId: 'workflow-minimal',
        status: 'CREATED',
        createdAt: '2023-01-01T00:00:00Z',
        updatedAt: '2023-01-01T00:00:00Z',
        mediaFile: {
          bucket: 'test-bucket',
          key: 'test.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date()
        },
        ttl: Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60)
      };

      expect(record.mediaInfo).toBeUndefined();
      expect(record.jobId).toBeUndefined();
      expect(record.outputFiles).toBeUndefined();
      expect(record.errorDetails).toBeUndefined();
    });
  });

  describe('Type Constraints', () => {
    it('should enforce MediaInfo type constraints', () => {
      // This test ensures TypeScript compilation catches type errors
      const videoInfo: MediaInfo = { type: 'video' };
      const audioInfo: MediaInfo = { type: 'audio' };
      const unknownInfo: MediaInfo = { type: 'unknown' };

      expect(['video', 'audio', 'unknown']).toContain(videoInfo.type);
      expect(['video', 'audio', 'unknown']).toContain(audioInfo.type);
      expect(['video', 'audio', 'unknown']).toContain(unknownInfo.type);
    });

    it('should enforce WorkflowInput priority constraints', () => {
      const priorities: Array<'low' | 'normal' | 'high' | 'urgent'> = ['low', 'normal', 'high', 'urgent'];
      
      priorities.forEach(priority => {
        const workflowInput: WorkflowInput = {
          workflowId: 'test',
          correlationId: 'test',
          mediaFile: {} as MediaFile,
          requestedBy: 'test',
          priority,
          outputBucket: 'test',
          outputPrefix: 'test'
        };
        
        expect(['low', 'normal', 'high', 'urgent']).toContain(workflowInput.priority);
      });
    });

    it('should enforce ConductorTask type constraints', () => {
      const taskTypes: Array<'HTTP' | 'LAMBDA' | 'WAIT' | 'DECISION' | 'FORK_JOIN' | 'SUB_WORKFLOW'> = 
        ['HTTP', 'LAMBDA', 'WAIT', 'DECISION', 'FORK_JOIN', 'SUB_WORKFLOW'];
      
      taskTypes.forEach(type => {
        const task: ConductorTask = {
          name: 'test',
          taskReferenceName: 'test',
          type,
          inputParameters: {}
        };
        
        expect(taskTypes).toContain(task.type);
      });
    });
  });
});