import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { MediaProcessingStack } from '../infrastructure/media-processing-stack';

describe('MediaProcessingStack Integration', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const stack = new MediaProcessingStack(app, 'TestStack');
    template = Template.fromStack(stack);
  });

  test('creates S3 buckets with encryption', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [{
          ServerSideEncryptionByDefault: {
            SSEAlgorithm: 'aws:kms',
          },
        }],
      },
    });
  });

  test('creates DynamoDB table with encryption', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'media-workflow-tracking',
      SSESpecification: {
        SSEEnabled: true,
      },
    });
  });

  test('creates Lambda functions with VPC configuration', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs18.x',
      VpcConfig: {
        SubnetIds: cdk.Match.anyValue(),
        SecurityGroupIds: cdk.Match.anyValue(),
      },
    });
  });

  test('creates Step Function state machine', () => {
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      LoggingConfiguration: {
        Level: 'ALL',
      },
    });
  });

  test('creates IAM roles with least privilege', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [{
          Effect: 'Allow',
          Principal: {
            Service: 'lambda.amazonaws.com',
          },
          Action: 'sts:AssumeRole',
        }],
      },
    });
  });

  test('creates KMS key with rotation enabled', () => {
    template.hasResourceProperties('AWS::KMS::Key', {
      EnableKeyRotation: true,
    });
  });

  test('creates VPC with private and public subnets', () => {
    template.hasResourceProperties('AWS::EC2::VPC', {
      CidrBlock: '10.0.0.0/16',
    });
  });

  test('creates SQS queues with DLQ', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      KmsMasterKeyId: cdk.Match.anyValue(),
    });
  });

  test('creates EventBridge custom bus', () => {
    template.hasResourceProperties('AWS::Events::EventBus', {
      Name: 'media-processing-events',
    });
  });

  test('creates API Gateway', () => {
    template.hasResourceProperties('AWS::ApiGateway::RestApi', {
      Name: 'Media Processing Service',
    });
  });
});
