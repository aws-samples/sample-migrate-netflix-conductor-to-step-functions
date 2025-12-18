/**
 * Media Conductor Workflow Stack
 * Enterprise-grade AWS infrastructure for media processing orchestration
 */

import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecsPatterns from 'aws-cdk-lib/aws-ecs-patterns';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as elasticache from 'aws-cdk-lib/aws-elasticache';
import { Construct } from 'constructs';
import { ConductorService } from './conductor-service';
import { configureS3ToSqsNotifications } from './s3-sqs-configuration';

export interface MediaConductorWorkflowStackProps extends cdk.StackProps {
  environment: string;
}

export class MediaConductorWorkflowStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MediaConductorWorkflowStackProps) {
    super(scope, id, props);

    const { environment } = props;

    // =============================================================================
    // S3 BUCKETS
    // =============================================================================

    // Media input bucket - create new bucket for Isengard account
    const mediaBucket = new s3.Bucket(this, 'MediaBucket', {
      bucketName: `media-conductor-vendor-bucket-${environment}-${this.account}`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: environment === 'prod',
      lifecycleRules: [{
        id: 'DeleteIncompleteMultipartUploads',
        abortIncompleteMultipartUploadAfter: cdk.Duration.days(7)
      }],
      removalPolicy: environment === 'prod' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: environment !== 'prod'
    });

    // Media output bucket - create new bucket for Isengard account
    const outputBucket = new s3.Bucket(this, 'OutputBucket', {
      bucketName: `media-conductor-output-bucket-${environment}-${this.account}`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: environment === 'prod',
      lifecycleRules: [{
        id: 'DeleteOldVersions',
        noncurrentVersionExpiration: cdk.Duration.days(30)
      }],
      removalPolicy: environment === 'prod' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: environment !== 'prod'
    });

    // =============================================================================
    // DYNAMODB TABLES
    // =============================================================================

    // Workflow tracking table
    const workflowTable = new dynamodb.Table(this, 'WorkflowTable', {
      tableName: `media-conductor-workflows-${environment}`,
      partitionKey: { name: 'workflowId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: environment === 'prod'
      },
      timeToLiveAttribute: 'ttl',
      removalPolicy: environment === 'prod' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY
    });

    // Add GSI for status queries
    workflowTable.addGlobalSecondaryIndex({
      indexName: 'StatusIndex',
      partitionKey: { name: 'status', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'createdAt', type: dynamodb.AttributeType.STRING }
    });

    // =============================================================================
    // SQS QUEUES
    // =============================================================================

    // Dead letter queue
    const dlq = new sqs.Queue(this, 'IngestDLQ', {
      queueName: `media-conductor-ingest-dlq-${environment}`,
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      retentionPeriod: cdk.Duration.days(14)
    });

    // Main ingest queue
    const ingestQueue = new sqs.Queue(this, 'IngestQueue', {
      queueName: `media-conductor-ingest-${environment}`,
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      visibilityTimeout: cdk.Duration.minutes(15),
      retentionPeriod: cdk.Duration.days(14),
      deadLetterQueue: {
        queue: dlq,
        maxReceiveCount: 3
      }
    });

    // =============================================================================
    // IAM ROLES
    // =============================================================================

    // MediaConvert service role
    const mediaConvertRole = new iam.Role(this, 'MediaConvertRole', {
      roleName: `MediaConvertRole-${environment}`,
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

    // =============================================================================
    // VPC AND ECS INFRASTRUCTURE
    // =============================================================================

    // VPC with unique CIDR to avoid conflicts
    const vpc = new ec2.Vpc(this, 'MediaConductorVpc', {
      vpcName: `media-conductor-vpc-${environment}`,
      ipAddresses: ec2.IpAddresses.cidr('10.1.0.0/16'),
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          cidrMask: 24,
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC
        },
        {
          cidrMask: 24,
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS
        }
      ]
    });

    // ECS Cluster with proper capacity providers
    const cluster = new ecs.Cluster(this, 'MediaConductorCluster', {
      clusterName: `media-conductor-cluster-${environment}`,
      vpc,
      containerInsights: true
    });

    // Add Fargate capacity providers explicitly
    cluster.addCapacity('DefaultAutoScalingGroup', {
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
      minCapacity: 1,        // Ensure at least 1 instance
      desiredCapacity: 1,    // Start with 1 instance
      maxCapacity: 3
    });

    // =============================================================================
    // LAMBDA FUNCTIONS
    // =============================================================================

    // Common Lambda environment variables
    const commonLambdaEnv = {
      WORKFLOW_TABLE: workflowTable.tableName,
      OUTPUT_BUCKET: outputBucket.bucketName,
      MEDIACONVERT_ROLE: mediaConvertRole.roleArn,
      ENVIRONMENT: environment
    };







    // =============================================================================
    // LAMBDA FUNCTIONS (HTTP TASK WORKERS)
    // =============================================================================

    // Media Info Lambda
    const mediaInfoLambda = new lambda.Function(this, 'MediaInfoLambda', {
      functionName: `media-conductor-media-info-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'src/lambdas/media-info-task.handler',
      code: lambda.Code.fromAsset('dist'),
      timeout: cdk.Duration.minutes(5),
      memorySize: 2048,
      environment: commonLambdaEnv,
      logGroup: new logs.LogGroup(this, 'MediaInfoLambdaLogGroup', {
        logGroupName: `/aws/lambda/media-conductor-media-info-${environment}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY
      }),
      tracing: lambda.Tracing.ACTIVE
    });

    const mediaInfoVersion = mediaInfoLambda.currentVersion;
    const mediaInfoAlias = new lambda.Alias(this, 'MediaInfoLambdaAlias', {
      aliasName: 'live',
      version: mediaInfoVersion,
      provisionedConcurrentExecutions: 1
    });

    // MediaConvert Lambda
    const mediaConvertLambda = new lambda.Function(this, 'MediaConvertLambda', {
      functionName: `media-conductor-mediaconvert-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'src/lambdas/mediaconvert-task.handler',
      code: lambda.Code.fromAsset('dist'),
      timeout: cdk.Duration.minutes(5),
      memorySize: 2048,
      environment: commonLambdaEnv,
      logGroup: new logs.LogGroup(this, 'MediaConvertLambdaLogGroup', {
        logGroupName: `/aws/lambda/media-conductor-mediaconvert-${environment}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY
      }),
      tracing: lambda.Tracing.ACTIVE
    });

    const mediaConvertVersion = mediaConvertLambda.currentVersion;
    const mediaConvertAlias = new lambda.Alias(this, 'MediaConvertLambdaAlias', {
      aliasName: 'live',
      version: mediaConvertVersion,
      provisionedConcurrentExecutions: 1
    });

    // Workflow Completion Lambda
    const workflowCompletionLambda = new lambda.Function(this, 'WorkflowCompletionLambda', {
      functionName: `media-conductor-workflow-completion-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'src/lambdas/workflow-completion.handler',
      code: lambda.Code.fromAsset('dist'),
      timeout: cdk.Duration.minutes(5),
      memorySize: 512,
      environment: {
        ...commonLambdaEnv,
        EVENT_BUS_NAME: 'default'
      },
      logGroup: new logs.LogGroup(this, 'WorkflowCompletionLambdaLogGroup', {
        logGroupName: `/aws/lambda/media-conductor-workflow-completion-${environment}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY
      }),
      tracing: lambda.Tracing.ACTIVE
    });

    // =============================================================================
    // AWS CONDUCTOR DEPLOYMENT ON ECS
    // =============================================================================

    // Create Conductor service with updated configuration
    const conductorServiceConstruct = new ConductorService(this, 'Conductor', {
      vpc,
      cluster,
      environment
    });

    // Use the load balancer from the ConductorService
    const loadBalancer = conductorServiceConstruct.loadBalancer;

    // =============================================================================
    // LAMBDA PERMISSIONS
    // =============================================================================



    // Grant permissions to Lambda functions
    workflowTable.grantReadWriteData(mediaInfoLambda);
    mediaBucket.grantRead(mediaInfoLambda);

    workflowTable.grantReadWriteData(mediaConvertLambda);
    mediaBucket.grantRead(mediaConvertLambda);
    outputBucket.grantReadWrite(mediaConvertLambda);
    
    mediaConvertLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'mediaconvert:CreateJob',
        'mediaconvert:GetJob',
        'mediaconvert:ListJobs',
        'mediaconvert:DescribeEndpoints'
      ],
      resources: ['*']
    }));

    mediaConvertLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['iam:PassRole'],
      resources: [mediaConvertRole.roleArn]
    }));

    // Grant permissions to workflow completion
    workflowTable.grantReadWriteData(workflowCompletionLambda);
    
    workflowCompletionLambda.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['events:PutEvents'],
      resources: ['*']
    }));

    // MediaConvert Callback Lambda
    const mediaConvertCallbackLambda = new lambda.Function(this, 'MediaConvertCallbackLambda', {
      functionName: `media-conductor-mediaconvert-callback-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'src/lambdas/mediaconvert-callback.handler',
      code: lambda.Code.fromAsset('dist'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
      environment: {
        CONDUCTOR_URL: `http://${loadBalancer.loadBalancerDnsName}:8080`
      }
    });

    // EventBridge rule for MediaConvert completion
    const mediaConvertRule = new events.Rule(this, 'MediaConvertCompletionRule', {
      eventPattern: {
        source: ['aws.mediaconvert'],
        detailType: ['MediaConvert Job State Change'],
        detail: {
          status: ['COMPLETE', 'ERROR']
        }
      }
    });
    mediaConvertRule.addTarget(new targets.LambdaFunction(mediaConvertCallbackLambda));



    // =============================================================================
    // API GATEWAY FOR LAMBDA FUNCTIONS
    // =============================================================================

    // API Gateway
    const api = new apigateway.RestApi(this, 'MediaConductorApi', {
      restApiName: `media-conductor-api-${environment}`,
      description: 'API Gateway for Media Conductor workflow tasks',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'X-Amz-Date', 'Authorization', 'X-Api-Key']
      }
    });

    // Media Info endpoint (use alias for provisioned concurrency)
    const mediaInfoIntegration = new apigateway.LambdaIntegration(mediaInfoAlias);
    api.root.addResource('media-info').addMethod('POST', mediaInfoIntegration);

    // MediaConvert endpoint (use alias for provisioned concurrency)
    const mediaConvertIntegration = new apigateway.LambdaIntegration(mediaConvertAlias);
    api.root.addResource('mediaconvert').addMethod('POST', mediaConvertIntegration);

    // Workflow completion endpoint
    const workflowCompletionIntegration = new apigateway.LambdaIntegration(workflowCompletionLambda);
    api.root.addResource('workflow-completion').addMethod('POST', workflowCompletionIntegration);

    // =============================================================================
    // INGEST LISTENER LAMBDA
    // =============================================================================

    // Ingest Listener Lambda (keeps Lambda for event processing)
    const ingestListener = new lambda.Function(this, 'IngestListener', {
      functionName: `media-conductor-ingest-listener-${environment}`,
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'src/lambdas/ingest-listener.handler',
      code: lambda.Code.fromAsset('dist'),
      timeout: cdk.Duration.minutes(5),
      memorySize: 512,
      environment: {
        ...commonLambdaEnv,
        CONDUCTOR_BASE_URL: `http://${loadBalancer.loadBalancerDnsName}:8080`,
        API_ENDPOINT: api.url
      },
      logGroup: new logs.LogGroup(this, 'IngestListenerLogGroup', {
        logGroupName: `/aws/lambda/media-conductor-ingest-listener-${environment}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY
      }),
      tracing: lambda.Tracing.ACTIVE
    });

    // Grant permissions to ingest listener
    workflowTable.grantReadWriteData(ingestListener);
    ingestQueue.grantConsumeMessages(ingestListener);

    // =============================================================================
    // EVENTBRIDGE RULES
    // =============================================================================

    // EventBridge rule for S3 object creation
    const s3ObjectCreatedRule = new events.Rule(this, 'S3ObjectCreatedRule', {
      ruleName: `media-conductor-s3-created-${environment}`,
      description: 'Route S3 object creation events to SQS',
      eventPattern: {
        source: ['aws.s3'],
        detailType: ['Object Created'],
        detail: {
          bucket: {
            name: [mediaBucket.bucketName]
          },
          object: {
            key: [{ prefix: 'input/' }]
          }
        }
      }
    });

    s3ObjectCreatedRule.addTarget(new targets.SqsQueue(ingestQueue));

    // Grant SQS permissions to receive EventBridge events
    ingestQueue.addToResourcePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      principals: [new iam.ServicePrincipal('events.amazonaws.com')],
      actions: ['sqs:SendMessage'],
      resources: [ingestQueue.queueArn],
      conditions: {
        StringEquals: {
          'aws:SourceAccount': this.account
        }
      }
    }));

    // Configure S3 to SQS direct notifications (replaces manual CLI commands)
    configureS3ToSqsNotifications(mediaBucket, ingestQueue, this.account);





    // =============================================================================
    // SQS EVENT SOURCE MAPPING
    // =============================================================================

    // Connect SQS to Lambda
    ingestListener.addEventSource(new lambdaEventSources.SqsEventSource(ingestQueue, {
      batchSize: 10,
      maxBatchingWindow: cdk.Duration.seconds(5),
      reportBatchItemFailures: true
    }));

    // =============================================================================
    // OUTPUTS
    // =============================================================================

    new cdk.CfnOutput(this, 'MediaBucketName', {
      value: mediaBucket.bucketName,
      description: 'Media input bucket name'
    });

    new cdk.CfnOutput(this, 'OutputBucketName', {
      value: outputBucket.bucketName,
      description: 'Media output bucket name (proxies go to /proxies prefix)'
    });

    new cdk.CfnOutput(this, 'WorkflowTableName', {
      value: workflowTable.tableName,
      description: 'Workflow tracking table name'
    });

    new cdk.CfnOutput(this, 'IngestQueueUrl', {
      value: ingestQueue.queueUrl,
      description: 'SQS queue URL for media ingest'
    });

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: api.url,
      description: 'API Gateway endpoint for Lambda functions'
    });

    new cdk.CfnOutput(this, 'ConductorServiceUrl', {
      value: `http://${loadBalancer.loadBalancerDnsName}:8080`,
      description: 'AWS Conductor service URL'
    });

    // Custom resource to register workflow
    const registerWorkflowLambda = new lambda.Function(this, 'RegisterWorkflowLambda', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
const axios = require('axios');
exports.handler = async (event) => {
  if (event.RequestType === 'Delete') return;
  const workflow = ${JSON.stringify(require('../../conductor-workflow.json'))};
  await axios.post('http://${loadBalancer.loadBalancerDnsName}:8080/api/metadata/workflow', workflow);
};
      `),
      timeout: cdk.Duration.seconds(30),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS }
    });

    new cdk.CustomResource(this, 'RegisterWorkflow', {
      serviceToken: registerWorkflowLambda.functionArn
    });


  }
}