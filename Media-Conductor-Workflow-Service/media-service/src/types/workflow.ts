/**
 * Media Conductor Workflow Service Types
 * Enterprise-grade type definitions for media processing workflows
 */

export interface MediaFile {
  bucket: string;
  key: string;
  size: number;
  contentType: string;
  etag: string;
  lastModified: string | Date;
}

export interface MediaInfo {
  type: 'audio' | 'video' | 'unknown';
  duration?: number;
  width?: number;
  height?: number;
  bitrate?: number;
  codec?: string;
  frameRate?: number;
  audioChannels?: number;
  audioSampleRate?: number;
}

export interface WorkflowInput {
  workflowId: string;
  correlationId: string;
  mediaFile: MediaFile;
  requestedBy: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  outputBucket: string;
  outputPrefix: string;
  notificationTopic?: string;
}

export interface WorkflowUpdates {
  status?: string;
  mediaInfo?: MediaInfo;
  jobId?: string;
  outputLocation?: string;
  processingTime?: number;
  completedAt?: string;
  outputFiles?: string[];
  errorDetails?: string;
}

export interface EventData {
  workflowId: string;
  status: string;
  mediaInfo?: MediaInfo;
  jobId?: string;
  outputLocation?: string;
  processingTime?: number;
}

export interface MediaConvertJobSettings {
  role: string;
  settings: {
    inputs: Array<{
      fileInput: string;
      audioSelectors?: Record<string, unknown>;
      videoSelector?: Record<string, unknown>;
    }>;
    outputGroups: Array<{
      name: string;
      outputGroupSettings: {
        type: string;
        fileGroupSettings?: {
          destination: string;
        };
      };
      outputs: Array<{
        nameModifier: string;
        videoDescription?: Record<string, unknown>;
        audioDescriptions?: Array<Record<string, unknown>>;
        containerSettings: Record<string, unknown>;
      }>;
    }>;
  };
  queue?: string;
  userMetadata?: Record<string, string>;
}

export interface ConductorTask {
  name: string;
  taskReferenceName: string;
  type: 'HTTP' | 'LAMBDA' | 'WAIT' | 'DECISION' | 'FORK_JOIN' | 'SUB_WORKFLOW';
  inputParameters: Record<string, unknown>;
  optional?: boolean;
  startDelay?: number;
  retryCount?: number;
  timeoutSeconds?: number;
}

export interface ConductorWorkflow {
  name: string;
  description: string;
  version: number;
  tasks: ConductorTask[];
  inputParameters?: string[];
  outputParameters?: Record<string, unknown>;
  failureWorkflow?: string;
  schemaVersion: number;
  restartable: boolean;
  workflowStatusListenerEnabled: boolean;
  timeoutPolicy: 'ALERT_ONLY' | 'TIME_OUT_WF';
  timeoutSeconds: number;
}

export interface S3Event {
  eventVersion: string;
  eventSource: string;
  awsRegion: string;
  eventTime: string;
  eventName: string;
  s3: {
    bucket: {
      name: string;
    };
    object: {
      key: string;
      size: number;
      etag: string;
    };
  };
}

export interface DynamoDBWorkflowRecord {
  workflowId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  mediaFile: MediaFile;
  mediaInfo?: MediaInfo;
  jobId?: string;
  outputFiles?: string[];
  errorDetails?: string;
  ttl: number;
}

// Constants
export const TTL_DAYS = 30;
export const TTL_SECONDS = TTL_DAYS * 24 * 60 * 60;