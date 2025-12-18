/**
 * Workflow Validation Utilities
 * Validates end-to-end workflow execution results
 */

import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient, GetItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import axios from 'axios';

export interface ValidationResult {
  success: boolean;
  errors: string[];
  warnings: string[];
  details: {
    dynamoRecord?: any;
    proxyFiles?: string[];
    conductorStatus?: string;
  };
}

export class WorkflowValidator {
  private s3Client: S3Client;
  private dynamoClient: DynamoDBClient;
  private config: {
    vendorBucket: string;
    proxiesBucket: string;
    workflowTable: string;
    conductorUrl: string;
    region: string;
  };

  constructor(config: {
    vendorBucket: string;
    proxiesBucket: string;
    workflowTable: string;
    conductorUrl: string;
    region: string;
  }) {
    this.config = config;
    this.s3Client = new S3Client({ region: config.region });
    this.dynamoClient = new DynamoDBClient({ region: config.region });
  }

  async validateWorkflow(workflowId: string, originalKey: string, expectedMediaType: string): Promise<ValidationResult> {
    const result: ValidationResult = {
      success: true,
      errors: [],
      warnings: [],
      details: {}
    };

    try {
      // 1. Validate DynamoDB record
      await this.validateDynamoRecord(workflowId, result);

      // 2. Validate proxy files in S3
      await this.validateProxyFiles(originalKey, expectedMediaType, result);

      // 3. Validate Conductor workflow status
      await this.validateConductorStatus(workflowId, result);

      result.success = result.errors.length === 0;
    } catch (error) {
      result.success = false;
      result.errors.push(`Validation failed: ${error}`);
    }

    return result;
  }

  private async validateDynamoRecord(workflowId: string, result: ValidationResult): Promise<void> {
    try {
      const response = await this.dynamoClient.send(new GetItemCommand({
        TableName: this.config.workflowTable,
        Key: marshall({ workflowId })
      }));

      if (!response.Item) {
        result.errors.push(`DynamoDB record not found for workflow ${workflowId}`);
        return;
      }

      const record = unmarshall(response.Item);
      result.details.dynamoRecord = record;

      // Validate required fields
      if (!record.status) {
        result.errors.push('DynamoDB record missing status field');
      } else if (record.status !== 'COMPLETED') {
        if (record.status === 'FAILED') {
          result.errors.push(`Workflow failed: ${record.errorMessage || 'Unknown error'}`);
        } else {
          result.warnings.push(`Workflow status is ${record.status}, expected COMPLETED`);
        }
      }

      if (!record.mediaFile) {
        result.errors.push('DynamoDB record missing mediaFile field');
      }

      if (!record.createdAt || !record.updatedAt) {
        result.warnings.push('DynamoDB record missing timestamp fields');
      }

    } catch (error) {
      result.errors.push(`Failed to validate DynamoDB record: ${error}`);
    }
  }

  private async validateProxyFiles(originalKey: string, expectedMediaType: string, result: ValidationResult): Promise<void> {
    try {
      // Determine expected proxy prefix
      const baseKey = originalKey.replace(/\.[^/.]+$/, ''); // Remove extension
      const proxyPrefix = `proxies/${baseKey}`;

      const response = await this.s3Client.send(new ListObjectsV2Command({
        Bucket: this.config.proxiesBucket,
        Prefix: proxyPrefix
      }));

      if (!response.Contents || response.Contents.length === 0) {
        result.errors.push(`No proxy files found with prefix: ${proxyPrefix}`);
        return;
      }

      const proxyFiles = response.Contents.map(obj => obj.Key!).filter(key => 
        key.includes('proxy') || key.includes('transcoded') || key.includes('converted')
      );

      if (proxyFiles.length === 0) {
        result.errors.push('No proxy files found (files without proxy/transcoded/converted in name)');
        return;
      }

      result.details.proxyFiles = proxyFiles;

      // Validate proxy file content
      for (const proxyFile of proxyFiles.slice(0, 3)) { // Check first 3 files
        try {
          const getResponse = await this.s3Client.send(new GetObjectCommand({
            Bucket: this.config.proxiesBucket,
            Key: proxyFile
          }));

          if (!getResponse.ContentLength || getResponse.ContentLength === 0) {
            result.errors.push(`Proxy file ${proxyFile} is empty`);
          }
        } catch (error) {
          result.errors.push(`Cannot read proxy file ${proxyFile}: ${error}`);
        }
      }

      // Validate expected file types based on media type
      const hasExpectedFormat = proxyFiles.some(file => {
        if (expectedMediaType === 'video') {
          return file.includes('.mp4') || file.includes('.webm') || file.includes('.mov');
        } else if (expectedMediaType === 'audio') {
          return file.includes('.mp3') || file.includes('.aac') || file.includes('.wav');
        }
        return true;
      });

      if (!hasExpectedFormat) {
        result.warnings.push(`No proxy files found with expected ${expectedMediaType} format`);
      }

    } catch (error) {
      result.errors.push(`Failed to validate proxy files: ${error}`);
    }
  }

  private async validateConductorStatus(workflowId: string, result: ValidationResult): Promise<void> {
    try {
      // Search for workflow by correlation ID or input parameters
      const searchResponse = await axios.get(`${this.config.conductorUrl}/api/workflow/search`, {
        params: {
          query: `workflowId:${workflowId}`,
          size: 10
        },
        timeout: 10000
      });

      if (!searchResponse.data.results || searchResponse.data.results.length === 0) {
        result.warnings.push(`No Conductor workflow found for workflowId: ${workflowId}`);
        return;
      }

      const workflow = searchResponse.data.results[0];
      result.details.conductorStatus = workflow.status;

      if (workflow.status !== 'COMPLETED') {
        if (workflow.status === 'FAILED') {
          result.errors.push(`Conductor workflow failed: ${workflow.reasonForIncompletion || 'Unknown reason'}`);
        } else {
          result.warnings.push(`Conductor workflow status is ${workflow.status}, expected COMPLETED`);
        }
      }

      // Validate task execution
      if (workflow.tasks) {
        const failedTasks = workflow.tasks.filter((task: any) => task.status === 'FAILED');
        if (failedTasks.length > 0) {
          result.errors.push(`${failedTasks.length} Conductor tasks failed`);
        }

        const completedTasks = workflow.tasks.filter((task: any) => task.status === 'COMPLETED');
        if (completedTasks.length === 0) {
          result.warnings.push('No Conductor tasks completed successfully');
        }
      }

    } catch (error) {
      result.warnings.push(`Could not validate Conductor status: ${error}`);
      // Don't fail validation if Conductor is not accessible
    }
  }

  async waitForWorkflowCompletion(workflowId: string, maxWaitTime: number = 240000): Promise<boolean> {
    const startTime = Date.now();
    const pollInterval = 5000; // 5 seconds

    while (Date.now() - startTime < maxWaitTime) {
      try {
        const result = await this.dynamoClient.send(new GetItemCommand({
          TableName: this.config.workflowTable,
          Key: marshall({ workflowId })
        }));

        if (result.Item) {
          const record = unmarshall(result.Item);
          
          if (record.status === 'COMPLETED') {
            return true;
          } else if (record.status === 'FAILED') {
            throw new Error(`Workflow failed: ${record.errorMessage || 'Unknown error'}`);
          }
        }

        await new Promise(resolve => setTimeout(resolve, pollInterval));
      } catch (error) {
        console.error(`Error checking workflow status: ${error}`);
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }
    }

    return false;
  }

  async getWorkflowMetrics(timeRange: { start: Date; end: Date }): Promise<{
    totalWorkflows: number;
    completedWorkflows: number;
    failedWorkflows: number;
    averageProcessingTime: number;
  }> {
    try {
      const response = await this.dynamoClient.send(new ScanCommand({
        TableName: this.config.workflowTable,
        FilterExpression: 'createdAt BETWEEN :start AND :end',
        ExpressionAttributeValues: marshall({
          ':start': timeRange.start.toISOString(),
          ':end': timeRange.end.toISOString()
        })
      }));

      const workflows = response.Items?.map(item => unmarshall(item)) || [];
      
      const totalWorkflows = workflows.length;
      const completedWorkflows = workflows.filter(w => w.status === 'COMPLETED').length;
      const failedWorkflows = workflows.filter(w => w.status === 'FAILED').length;
      
      const processingTimes = workflows
        .filter(w => w.status === 'COMPLETED' && w.createdAt && w.updatedAt)
        .map(w => new Date(w.updatedAt).getTime() - new Date(w.createdAt).getTime());
      
      const averageProcessingTime = processingTimes.length > 0 
        ? processingTimes.reduce((a, b) => a + b, 0) / processingTimes.length 
        : 0;

      return {
        totalWorkflows,
        completedWorkflows,
        failedWorkflows,
        averageProcessingTime
      };
    } catch (error) {
      throw new Error(`Failed to get workflow metrics: ${error}`);
    }
  }
}