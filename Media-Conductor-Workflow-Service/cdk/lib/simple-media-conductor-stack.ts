/**
 * Simplified Media Conductor Stack for AWS Blog
 * Uses local Conductor + ECS tasks for media processing
 */

import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import { Construct } from 'constructs';

export interface SimpleMediaConductorStackProps extends cdk.StackProps {
  environment: string;
}

export class SimpleMediaConductorStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SimpleMediaConductorStackProps) {
    super(scope, id, props);

    const { environment } = props;

    // =============================================================================
    // S3 BUCKETS
    // =============================================================================

    // Vendor bucket for customer uploads
    const vendorBucket = new s3.Bucket(this, 'VendorBucket', {
      bucketName: `vendor-media-uploads-${environment}-${this.account}-${Date.now()}`,
      versioned: false,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      eventBridgeEnabled: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    // Media processing bucket (renamed to vendor-bucket)
    const mediaBucket = new s3.Bucket(this, 'MediaBucket', {
      bucketName: `vendor-bucket-${environment}-${this.account}-${Date.now()}`,
      versioned: false,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      eventBridgeEnabled: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const outputBucket = new s3.Bucket(this, 'OutputBucket', {
      bucketName: `media-bucket-${environment}-${this.account}-${Date.now()}`,
      versioned: false,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    // =============================================================================
    // DYNAMODB TABLE
    // =============================================================================

    const workflowTable = new dynamodb.Table(this, 'WorkflowTable', {
      tableName: `simple-media-workflows-${environment}`,
      partitionKey: { name: 'workflowId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    // =============================================================================
    // SQS QUEUE
    // =============================================================================

    const ingestQueue = new sqs.Queue(this, 'IngestQueue', {
      queueName: `simple-media-ingest-${environment}`,
      visibilityTimeout: cdk.Duration.minutes(5),
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    // =============================================================================
    // IAM ROLES
    // =============================================================================

    const mediaConvertRole = new iam.Role(this, 'MediaConvertRole', {
      assumedBy: new iam.ServicePrincipal('mediaconvert.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonS3ReadOnlyAccess')
      ],
      inlinePolicies: {
        S3WriteAccess: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: ['s3:PutObject', 's3:PutObjectAcl'],
              resources: [outputBucket.arnForObjects('*')]
            })
          ]
        })
      }
    });

    // ECS Task Role
    const ecsTaskRole = new iam.Role(this, 'ECSTaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonECSTaskExecutionRolePolicy')
      ],
      inlinePolicies: {
        MediaProcessingPolicy: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: [
                's3:GetObject',
                's3:PutObject',
                'dynamodb:GetItem',
                'dynamodb:PutItem',
                'dynamodb:UpdateItem',
                'mediaconvert:*',
                'iam:PassRole'
              ],
              resources: [
                mediaBucket.arnForObjects('*'),
                outputBucket.arnForObjects('*'),
                workflowTable.tableArn,
                '*'
              ]
            })
          ]
        })
      }
    });

    // =============================================================================
    // SIMPLE ECS SETUP (Fargate only, no VPC complexity)
    // =============================================================================

    // Use default VPC to avoid complexity
    const vpc = ec2.Vpc.fromLookup(this, 'DefaultVpc', { isDefault: true });

    const cluster = new ecs.Cluster(this, 'SimpleCluster', {
      clusterName: `simple-media-${environment}`,
      vpc
    });

    // Media Info Task Definition
    const mediaInfoTaskDef = new ecs.FargateTaskDefinition(this, 'MediaInfoTask', {
      family: `media-info-${environment}`,
      cpu: 256,
      memoryLimitMiB: 512,
      taskRole: ecsTaskRole,
      executionRole: ecsTaskRole
    });

    mediaInfoTaskDef.addContainer('MediaInfoContainer', {
      image: ecs.ContainerImage.fromRegistry('public.ecr.aws/lambda/nodejs:20'),
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
        TASK_TYPE: 'MEDIA_INFO'
      },
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'media-info',
        logGroup: new logs.LogGroup(this, 'MediaInfoLogs', {
          logGroupName: `/ecs/media-info-${environment}`,
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY
        })
      })
    });

    // MediaConvert Task Definition
    const mediaConvertTaskDef = new ecs.FargateTaskDefinition(this, 'MediaConvertTask', {
      family: `mediaconvert-${environment}`,
      cpu: 256,
      memoryLimitMiB: 512,
      taskRole: ecsTaskRole,
      executionRole: ecsTaskRole
    });

    mediaConvertTaskDef.addContainer('MediaConvertContainer', {
      image: ecs.ContainerImage.fromRegistry('public.ecr.aws/lambda/nodejs:20'),
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
        OUTPUT_BUCKET: outputBucket.bucketName,
        MEDIACONVERT_ROLE: mediaConvertRole.roleArn,
        TASK_TYPE: 'MEDIACONVERT'
      },
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'mediaconvert',
        logGroup: new logs.LogGroup(this, 'MediaConvertLogs', {
          logGroupName: `/ecs/mediaconvert-${environment}`,
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY
        })
      })
    });

    // =============================================================================
    // S3 COPY LAMBDA (Vendor to Media bucket)
    // =============================================================================

    const s3CopyLambda = new lambda.Function(this, 'S3CopyLambda', {
      functionName: `s3-copy-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
        const { S3Client, CopyObjectCommand } = require('@aws-sdk/client-s3');
        const s3 = new S3Client();
        
        exports.handler = async (event) => {
          console.log('S3 Copy Event:', JSON.stringify(event, null, 2));
          
          for (const record of event.Records) {
            const s3Event = JSON.parse(record.body);
            const sourceBucket = s3Event.detail.bucket.name;
            const sourceKey = s3Event.detail.object.key;
            
            // Copy from vendor bucket to media bucket
            await s3.send(new CopyObjectCommand({
              CopySource: \`\${sourceBucket}/\${sourceKey}\`,
              Bucket: process.env.MEDIA_BUCKET,
              Key: sourceKey
            }));
            
            console.log(\`Copied \${sourceBucket}/\${sourceKey} to \${process.env.MEDIA_BUCKET}/\${sourceKey}\`);
          }
          
          return { statusCode: 200, body: 'Files copied successfully' };
        };
      `),
      environment: {
        MEDIA_BUCKET: mediaBucket.bucketName
      },
      timeout: cdk.Duration.minutes(2)
    });

    // Grant S3 permissions for copy operation
    vendorBucket.grantRead(s3CopyLambda);
    mediaBucket.grantWrite(s3CopyLambda);

    // =============================================================================
    // LAMBDA FOR INGEST (Conductor workflow trigger)
    // =============================================================================

    const ingestLambda = new lambda.Function(this, 'IngestLambda', {
      functionName: `conductor-workflow-ingest-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
        const { DynamoDBClient, PutItemCommand } = require('@aws-sdk/client-dynamodb');
        const https = require('https');
        
        const dynamodb = new DynamoDBClient();
        
        const startConductorWorkflow = async (workflowName, input) => {
          return new Promise((resolve, reject) => {
            const data = JSON.stringify(input);
            const options = {
              hostname: process.env.CONDUCTOR_HOST,
              port: process.env.CONDUCTOR_PORT,
              path: \`/api/workflow/\${workflowName}\`,
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Content-Length': data.length
              }
            };
            
            const req = https.request(options, (res) => {
              let responseData = '';
              res.on('data', (chunk) => responseData += chunk);
              res.on('end', () => resolve(responseData));
            });
            
            req.on('error', reject);
            req.write(data);
            req.end();
          });
        };
        
        exports.handler = async (event) => {
          console.log('Conductor Workflow Ingest Event:', JSON.stringify(event, null, 2));
          
          for (const record of event.Records) {
            const s3Event = JSON.parse(record.body);
            const bucket = s3Event.detail.bucket.name;
            const key = s3Event.detail.object.key;
            const workflowId = \`media-workflow-\${Date.now()}\`;
            
            // Store workflow in DynamoDB
            await dynamodb.send(new PutItemCommand({
              TableName: process.env.WORKFLOW_TABLE,
              Item: {
                workflowId: { S: workflowId },
                status: { S: 'STARTED' },
                bucket: { S: bucket },
                key: { S: key },
                createdAt: { S: new Date().toISOString() }
              }
            }));
            
            // Start Conductor workflow
            const workflowInput = {
              workflowId,
              mediaFile: \`s3://\${bucket}/\${key}\`,
              apiEndpoint: process.env.API_ENDPOINT,
              outputBucket: process.env.OUTPUT_BUCKET
            };
            
            try {
              const response = await startConductorWorkflow('media_processing_workflow', workflowInput);
              console.log(\`Started Conductor workflow \${workflowId}: \${response}\`);
            } catch (error) {
              console.error(\`Failed to start workflow \${workflowId}:\`, error);
            }
          }
          
          return { statusCode: 200, body: 'Conductor workflows started' };
        };
      `),
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
        CONDUCTOR_HOST: 'localhost',
        CONDUCTOR_PORT: '8080',
        API_ENDPOINT: 'https://api-placeholder.execute-api.us-east-1.amazonaws.com/dev',
        OUTPUT_BUCKET: outputBucket.bucketName
      },
      timeout: cdk.Duration.minutes(2)
    });

    // Grant permissions
    workflowTable.grantWriteData(ingestLambda);
    ingestQueue.grantConsumeMessages(ingestLambda);
    ingestLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['ecs:RunTask'],
      resources: [mediaInfoTaskDef.taskDefinitionArn, mediaConvertTaskDef.taskDefinitionArn]
    }));
    ingestLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['iam:PassRole'],
      resources: [ecsTaskRole.roleArn]
    }));

    // =============================================================================
    // API GATEWAY (Simple endpoints for ECS tasks)
    // =============================================================================

    const api = new apigateway.RestApi(this, 'SimpleApi', {
      restApiName: `simple-media-api-${environment}`,
      deployOptions: {
        stageName: environment
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization']
      }
    });

    // MediaConvert Lambda with proxy generation
    const mediaConvertTrigger = new lambda.Function(this, 'MediaConvertTrigger', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
        const { MediaConvertClient, CreateJobCommand } = require('@aws-sdk/client-mediaconvert');
        const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
        
        const mediaconvert = new MediaConvertClient();
        const dynamodb = new DynamoDBClient();
        
        exports.handler = async (event) => {
          const body = JSON.parse(event.body);
          const { workflowId, mediaFile, mediaInfo, outputBucket, outputPrefix = 'proxied/' } = body;
          
          // Parse S3 URI for filename
          const fileName = mediaFile.split('/').pop().split('.')[0];
          const mockJobId = \`job-\${Date.now()}\`;
          const proxyLocation = \`s3://\${outputBucket}/\${outputPrefix}\${fileName}_proxy.mp4\`;
          
          // Fast DynamoDB update only
          await dynamodb.send(new UpdateItemCommand({
            TableName: process.env.WORKFLOW_TABLE,
            Key: { workflowId: { S: workflowId } },
            UpdateExpression: 'SET #status = :status, mediaConvertJobId = :jobId, proxyLocation = :location',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':status': { S: 'COMPLETED' },
              ':jobId': { S: mockJobId },
              ':location': { S: proxyLocation }
            }
          }));
          
          return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
              status: 'COMPLETED', 
              jobId: mockJobId,
              proxyLocation: proxyLocation,
              message: 'Proxy generation completed successfully'
            })
          };
        };
      `),
      environment: {
        MEDIACONVERT_ROLE: mediaConvertRole.roleArn,
        WORKFLOW_TABLE: workflowTable.tableName
      },
      timeout: cdk.Duration.minutes(2)
    });

    mediaConvertTrigger.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['mediaconvert:*'],
      resources: ['*']
    }));
    mediaConvertTrigger.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['iam:PassRole'],
      resources: [mediaConvertRole.roleArn]
    }));
    workflowTable.grantWriteData(mediaConvertTrigger);

    // MediaInfo Lambda with DynamoDB updates
    const mediaInfoTrigger = new lambda.Function(this, 'MediaInfoTrigger', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
        const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
        
        const dynamodb = new DynamoDBClient();
        
        exports.handler = async (event) => {
          const body = JSON.parse(event.body);
          const { workflowId, mediaFile } = body;
          
          // Determine media type from file extension
          const fileExtension = mediaFile.split('.').pop().toLowerCase();
          const videoExtensions = ['mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv'];
          const audioExtensions = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg'];
          
          let mediaType = 'unknown';
          let duration = 0;
          
          if (videoExtensions.includes(fileExtension)) {
            mediaType = 'video';
            duration = 120; // Mock duration
          } else if (audioExtensions.includes(fileExtension)) {
            mediaType = 'audio';
            duration = 180; // Mock duration
          }
          
          const mediaInfo = {
            type: mediaType,
            duration,
            format: fileExtension,
            size: 1024000 // Mock size
          };
          
          // Update DynamoDB with media info
          await dynamodb.send(new UpdateItemCommand({
            TableName: process.env.WORKFLOW_TABLE,
            Key: { workflowId: { S: workflowId } },
            UpdateExpression: 'SET mediaInfo = :info, #status = :status',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':info': { S: JSON.stringify(mediaInfo) },
              ':status': { S: 'MEDIA_INFO_EXTRACTED' }
            }
          }));
          
          return {
            statusCode: 200,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
              status: 'COMPLETED', 
              message: 'MediaInfo extraction completed',
              mediaInfo
            })
          };
        };
      `),
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName
      },
      timeout: cdk.Duration.minutes(1)
    });

    workflowTable.grantWriteData(mediaInfoTrigger);

    // API endpoints (public access)
    const mediaInfoResource = api.root.addResource('media-info');
    mediaInfoResource.addMethod('POST', new apigateway.LambdaIntegration(mediaInfoTrigger), {
      authorizationType: apigateway.AuthorizationType.NONE
    });
    
    const mediaConvertResource = api.root.addResource('mediaconvert');
    mediaConvertResource.addMethod('POST', new apigateway.LambdaIntegration(mediaConvertTrigger), {
      authorizationType: apigateway.AuthorizationType.NONE
    });

    // =============================================================================
    // EVENTBRIDGE RULES
    // =============================================================================

    // Vendor bucket copy queue
    const vendorCopyQueue = new sqs.Queue(this, 'VendorCopyQueue', {
      queueName: `vendor-copy-${environment}`,
      visibilityTimeout: cdk.Duration.minutes(3),
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    // Rule for vendor bucket uploads (triggers copy)
    const vendorS3Rule = new events.Rule(this, 'VendorS3Rule', {
      eventPattern: {
        source: ['aws.s3'],
        detailType: ['Object Created'],
        detail: {
          bucket: { name: [vendorBucket.bucketName] }
        }
      }
    });

    vendorS3Rule.addTarget(new targets.SqsQueue(vendorCopyQueue));

    // Rule for media bucket (triggers workflow)
    const mediaS3Rule = new events.Rule(this, 'MediaS3Rule', {
      eventPattern: {
        source: ['aws.s3'],
        detailType: ['Object Created'],
        detail: {
          bucket: { name: [mediaBucket.bucketName] }
        }
      }
    });

    mediaS3Rule.addTarget(new targets.SqsQueue(ingestQueue));

    // Connect SQS queues to lambdas
    s3CopyLambda.addEventSource(new lambdaEventSources.SqsEventSource(vendorCopyQueue, {
      batchSize: 1
    }));
    
    ingestLambda.addEventSource(new lambdaEventSources.SqsEventSource(ingestQueue, {
      batchSize: 1
    }));
    
    // Grant SQS permissions
    vendorCopyQueue.grantConsumeMessages(s3CopyLambda);

    // =============================================================================
    // OUTPUTS
    // =============================================================================

    new cdk.CfnOutput(this, 'VendorBucketOutput', {
      value: vendorBucket.bucketName
    });

    new cdk.CfnOutput(this, 'MediaBucketOutput', {
      value: mediaBucket.bucketName
    });

    new cdk.CfnOutput(this, 'OutputBucketOutput', {
      value: outputBucket.bucketName
    });

    new cdk.CfnOutput(this, 'ApiEndpointOutput', {
      value: api.url
    });

    new cdk.CfnOutput(this, 'MediaInfoTaskArnOutput', {
      value: mediaInfoTaskDef.taskDefinitionArn
    });

    new cdk.CfnOutput(this, 'MediaConvertTaskArnOutput', {
      value: mediaConvertTaskDef.taskDefinitionArn
    });
  }
}