import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export class MediaProcessingStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const PREFIX = 'Media-SFN';

    // KMS Key for encryption
    const kmsKey = new kms.Key(this, `${PREFIX}-Key`, {
      description: 'KMS key for media processing encryption',
      enableKeyRotation: true,
    });

    // VPC for isolation
    const vpc = new ec2.Vpc(this, `${PREFIX}-Vpc`, {
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          cidrMask: 24,
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
        },
        {
          cidrMask: 24,
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
        },
      ],
    });

    // S3 Buckets
    const inputBucket = new s3.Bucket(this, `${PREFIX}-InputBucket`, {
      bucketName: `${PREFIX.toLowerCase()}-inputbucket-092825`,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: kmsKey,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      versioned: true,
      eventBridgeEnabled: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const outputBucket = new s3.Bucket(this, `${PREFIX}-OutputBucket`, {
      bucketName: `${PREFIX.toLowerCase()}-outputbucket-092825`,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: kmsKey,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // DynamoDB Table for workflow tracking
    const workflowTable = new dynamodb.Table(this, `${PREFIX}-WorkflowTable`, {
      tableName: `${PREFIX}-workflow-tracking`,
      partitionKey: { name: 'workflowId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'timestamp', type: dynamodb.AttributeType.NUMBER },
      encryption: dynamodb.TableEncryption.CUSTOMER_MANAGED,
      encryptionKey: kmsKey,
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // SQS Queues
    const dlq = new sqs.Queue(this, `${PREFIX}-DLQ`, {
      queueName: `${PREFIX}-processing-dlq`,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: kmsKey,
    });

    const processingQueue = new sqs.Queue(this, `${PREFIX}-ProcessingQueue`, {
      queueName: `${PREFIX}-processing-queue`,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: kmsKey,
      deadLetterQueue: {
        queue: dlq,
        maxReceiveCount: 3,
      },
    });

    // EventBridge Custom Bus
    const eventBus = new events.EventBus(this, `${PREFIX}-EventBus`, {
      eventBusName: `${PREFIX}-processing-events`,
    });

    // MediaConvert Service Role
    const mediaConvertRole = new iam.Role(this, `${PREFIX}-MediaConvertRole`, {
      assumedBy: new iam.ServicePrincipal('mediaconvert.amazonaws.com'),
      inlinePolicies: {
        MediaConvertPolicy: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: ['s3:GetObject', 's3:PutObject'],
              resources: [inputBucket.bucketArn + '/*', outputBucket.bucketArn + '/*'],
            }),
            new iam.PolicyStatement({
              effect: iam.Effect.ALLOW,
              actions: ['kms:Decrypt', 'kms:GenerateDataKey'],
              resources: [kmsKey.keyArn],
            }),
          ],
        }),
      },
    });

    // Base IAM policy for all Lambda functions
    const baseLambdaPolicy = new iam.PolicyDocument({
      statements: [
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['s3:GetObject', 's3:PutObject'],
          resources: [inputBucket.bucketArn + '/*', outputBucket.bucketArn + '/*'],
        }),
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: [
            'dynamodb:PutItem',
            'dynamodb:GetItem',
            'dynamodb:UpdateItem',
            'dynamodb:Query',
          ],
          resources: [workflowTable.tableArn],
        }),
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['kms:Decrypt', 'kms:GenerateDataKey'],
          resources: [kmsKey.keyArn],
        }),
      ],
    });

    // Lambda Functions with individual roles
    const ingestListener = new lambda.Function(this, `${PREFIX}-IngestListener`, {
      functionName: `${PREFIX}-IngestListener`,
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'ingest-listener.handler',
      code: lambda.Code.fromAsset('lib/lambda'),
      vpc,
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
        EVENT_BUS_NAME: eventBus.eventBusName,
      },
    });

    const mediaInfoTask = new lambda.Function(this, `${PREFIX}-MediaInfoTask`, {
      functionName: `${PREFIX}-MediaInfoTask`,
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'media-info-task.handler',
      code: lambda.Code.fromAsset('lib/lambda'),
      vpc,
      timeout: cdk.Duration.minutes(5),
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
      },
    });

    const mediaConvertTask = new lambda.Function(this, `${PREFIX}-MediaConvertTask`, {
      functionName: `${PREFIX}-MediaConvertTask`,
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'mediaconvert-task.handler',
      code: lambda.Code.fromAsset('lib/lambda'),
      vpc,
      timeout: cdk.Duration.minutes(5),
      environment: {
        OUTPUT_BUCKET: outputBucket.bucketName,
        WORKFLOW_TABLE: workflowTable.tableName,
        MEDIACONVERT_ROLE_ARN: mediaConvertRole.roleArn,
      },
    });

    const workflowCompletion = new lambda.Function(this, `${PREFIX}-WorkflowCompletion`, {
      functionName: `${PREFIX}-WorkflowCompletion`,
      runtime: lambda.Runtime.NODEJS_18_X,
      handler: 'workflow-completion.handler',
      code: lambda.Code.fromAsset('lib/lambda'),
      vpc,
      environment: {
        WORKFLOW_TABLE: workflowTable.tableName,
        EVENT_BUS_NAME: eventBus.eventBusName,
      },
    });

    // Grant permissions to Lambda functions
    inputBucket.grantRead(ingestListener);
    inputBucket.grantRead(mediaInfoTask);
    outputBucket.grantWrite(mediaConvertTask);
    workflowTable.grantReadWriteData(ingestListener);
    workflowTable.grantReadWriteData(mediaInfoTask);
    workflowTable.grantReadWriteData(mediaConvertTask);
    workflowTable.grantReadWriteData(workflowCompletion);
    eventBus.grantPutEventsTo(ingestListener);
    eventBus.grantPutEventsTo(workflowCompletion);

    // Grant MediaConvert permissions
    mediaConvertTask.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['mediaconvert:*'],
        resources: ['*'],
      })
    );

    mediaConvertTask.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['iam:PassRole'],
        resources: [`arn:aws:iam::${this.account}:role/*`],
        conditions: {
          StringEquals: {
            'iam:PassedToService': 'mediaconvert.amazonaws.com',
          },
        },
      })
    );

    workflowCompletion.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['mediaconvert:GetJob'],
        resources: ['*'],
      })
    );

    // Step Function Definition
    const mediaInfoStep = new tasks.LambdaInvoke(this, `${PREFIX}-ExtractMediaInfo`, {
      lambdaFunction: mediaInfoTask,
      outputPath: '$.Payload',
    });

    const mediaConvertStep = new tasks.LambdaInvoke(this, `${PREFIX}-CreateTranscodingJob`, {
      lambdaFunction: mediaConvertTask,
      outputPath: '$.Payload',
    });

    const completionStep = new tasks.LambdaInvoke(this, `${PREFIX}-CompleteWorkflow`, {
      lambdaFunction: workflowCompletion,
      outputPath: '$.Payload',
    });

    const definition = mediaInfoStep.next(mediaConvertStep).next(completionStep);

    // Step Function State Machine
    const stateMachine = new sfn.StateMachine(this, `${PREFIX}-StateMachine`, {
      stateMachineName: `${PREFIX}-ProcessingStateMachine`,
      definition,
      timeout: cdk.Duration.hours(2),
      logs: {
        destination: new logs.LogGroup(this, `${PREFIX}-StateMachineLogGroup`, {
          logGroupName: `/aws/stepfunctions/${PREFIX}-ProcessingStateMachine`,
        }),
        level: sfn.LogLevel.ALL,
      },
    });

    // Grant Step Function permissions and add environment variable
    stateMachine.grantStartExecution(ingestListener);
    ingestListener.addEnvironment('STATE_MACHINE_ARN', stateMachine.stateMachineArn);

    // EventBridge Rule to route S3 events to SQS (using default EventBridge bus)
    new events.Rule(this, `${PREFIX}-S3EventRule`, {
      eventPattern: {
        source: ['aws.s3'],
        detailType: ['Object Created'],
        detail: {
          bucket: {
            name: [inputBucket.bucketName],
          },
        },
      },
      targets: [new targets.SqsQueue(processingQueue)],
    });

    // Lambda SQS Event Source
    ingestListener.addEventSource(
      new lambdaEventSources.SqsEventSource(processingQueue, {
        batchSize: 10,
        maxBatchingWindow: cdk.Duration.seconds(5),
      })
    );

    // API Gateway
    const api = new apigateway.RestApi(this, `${PREFIX}-Api`, {
      restApiName: `${PREFIX}-Processing-Service`,
      description: 'API for media processing workflows',
    });

    const workflowResource = api.root.addResource('workflow');
    workflowResource.addMethod('GET'); // Get workflow status
    workflowResource.addMethod('POST'); // Start workflow

    // Outputs
    new cdk.CfnOutput(this, 'InputBucketName', {
      value: inputBucket.bucketName,
      description: 'Name of the input S3 bucket',
    });

    new cdk.CfnOutput(this, 'OutputBucketName', {
      value: outputBucket.bucketName,
      description: 'Name of the output S3 bucket',
    });

    new cdk.CfnOutput(this, 'StateMachineArn', {
      value: stateMachine.stateMachineArn,
      description: 'ARN of the Step Function state machine',
    });

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: api.url,
      description: 'API Gateway endpoint URL',
    });
  }
}
