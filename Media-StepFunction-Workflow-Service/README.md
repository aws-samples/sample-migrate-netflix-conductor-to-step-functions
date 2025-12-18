# Media StepFunction Workflow Service

## ⚠️ Important: Sample Code for Educational Purposes

**This is sample code provided for educational and demonstration purposes only.**

This code is NOT intended for production use without additional security hardening, testing, and review. Before deploying to production environments, you must:

- Conduct a thorough security review with your organization's security team
- Perform comprehensive testing including penetration testing
- Implement additional security controls based on your specific requirements
- Follow the [AWS Well-Architected Framework](https://aws.amazon.com/architecture/well-architected/)
- Review and implement [AWS Security Best Practices](https://aws.amazon.com/security/best-practices/)
- Consider engaging AWS Professional Services for production deployments

This sample demonstrates migration patterns from Netflix Conductor to AWS Step Functions and should be adapted to meet your organization's specific security, compliance, and operational requirements.

---

A sample media processing orchestration platform built with AWS StepFunctions, providing automated video/audio transcoding workflows with real-time monitoring and error handling.

## Architecture Overview

![Alt text for the image](Architecture.jpg "Media StepFunction Workflow Service Architecture Diagram")

## Core Components

### AWS Services Used
- **AWS StepFunctions**: Workflow orchestration
- **AWS MediaConvert**: Video/audio transcoding
- **AWS Lambda**: Serverless processing functions
- **Amazon S3**: Media storage (input/output buckets)
- **Amazon DynamoDB**: Workflow state tracking
- **Amazon EventBridge**: Event routing
- **Amazon SQS**: Message queuing with DLQ
- **AWS IAM**: Least privilege access control
- **Amazon VPC**: Network isolation
- **AWS KMS**: Encryption at rest

### Lambda Functions
1. **ingest-listener**: Processes S3 upload events and initiates workflows
2. **media-info-task**: Extracts media metadata and format information
3. **mediaconvert-task**: Creates and manages MediaConvert transcoding jobs
4. **workflow-completion**: Handles job completion and status updates

## Features

- ✅ Event-driven processing triggered by S3 uploads
- ✅ Automatic media format detection and transcoding
- ✅ Real-time workflow monitoring and status tracking
- ✅ Comprehensive error handling and dead letter queues
- ✅ Security best practices (least privilege, KMS encryption, VPC isolation)
- ✅ Infrastructure as Code with AWS CDK v2
- ✅ Complete test suite with coverage reporting
- ✅ TypeScript implementation with strict typing

## Prerequisites

- Node.js 18.x or later
- AWS CLI configured with appropriate permissions
- AWS CDK v2 installed globally: `npm install -g aws-cdk`
- Docker (for local testing)

## Quick Start

### 1. Installation

```bash
git clone <repository-url>
cd Media-StepFunction-Workflow-Service
npm run setup
```

### 2. Configuration

Set up your AWS environment:

```bash
export AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export AWS_REGION=us-east-1
```

### 3. Bootstrap CDK (first time only)

```bash
cdk bootstrap aws://$AWS_ACCOUNT_ID/$AWS_REGION
```

### 4. Deploy Infrastructure

```bash
npm run deploy
```

### 5. Test the Workflow

Upload a media file to the input bucket:

```bash
aws s3 cp sample-video.mp4 s3://media-input-$AWS_ACCOUNT_ID-$AWS_REGION/
```

## Development

### Project Structure

```
src/
├── app.ts                          # CDK app entry point
├── infrastructure/
│   └── media-processing-stack.ts   # Main CDK stack
├── lambda/
│   ├── ingest-listener.ts          # S3 event processor
│   ├── media-info-task.ts          # Media metadata extraction
│   ├── mediaconvert-task.ts        # MediaConvert job creation
│   ├── workflow-completion.ts      # Workflow completion handler
│   └── __tests__/                  # Unit tests
│       ├── ingest-listener.test.ts
│       └── media-info-task.test.ts
```

### Available Scripts

```bash
# Development
npm run build          # Compile TypeScript
npm run watch          # Watch mode compilation
npm run lint           # Run ESLint
npm run lint:fix       # Fix ESLint issues
npm run format         # Format code with Prettier

# Testing
npm run test           # Run unit tests
npm run test:watch     # Run tests in watch mode
npm run test:coverage  # Run tests with coverage

# Deployment
npm run synth          # Synthesize CloudFormation
npm run deploy         # Deploy to AWS
npm run destroy        # Destroy stack
```

### Running Tests

```bash
# Run all tests
npm test

# Run tests with coverage
npm run test:coverage

# Run tests in watch mode
npm run test:watch
```

### Code Quality

The project enforces code quality through:
- **ESLint**: TypeScript linting with strict rules
- **Prettier**: Code formatting
- **Jest**: Unit testing with coverage requirements (80% threshold)
- **TypeScript**: Strict type checking

## Workflow Process

1. **File Upload**: Media file uploaded to S3 input bucket
2. **Event Trigger**: S3 event triggers ingest-listener Lambda
3. **Workflow Initiation**: StepFunction state machine starts
4. **Media Analysis**: Extract metadata and format information
5. **Job Creation**: Create MediaConvert transcoding job
6. **Processing**: MediaConvert processes the media file
7. **Completion**: Workflow completion handler updates status
8. **Notification**: EventBridge publishes completion events

## Monitoring and Observability

### CloudWatch Logs
- All Lambda functions log to CloudWatch
- StepFunction execution logs available
- MediaConvert job logs tracked

### DynamoDB Tracking
- Real-time workflow status in DynamoDB
- Complete audit trail of processing steps
- Error messages and timestamps

### EventBridge Events
- Workflow started events
- Workflow completed/failed events
- Custom event routing capabilities

## Security Features

### Encryption
- S3 buckets encrypted with KMS
- DynamoDB table encrypted with customer-managed KMS key
- SQS queues encrypted with KMS

### Network Security
- Lambda functions deployed in private VPC subnets
- No direct internet access for processing functions
- NAT Gateway for outbound connectivity

### IAM Security
- Least privilege access policies
- Function-specific IAM roles
- No hardcoded credentials

## Configuration

### Environment Variables

The following environment variables are automatically set by CDK:

- `WORKFLOW_TABLE`: DynamoDB table name for workflow tracking
- `EVENT_BUS_NAME`: EventBridge custom bus name
- `OUTPUT_BUCKET`: S3 output bucket name
- `STATE_MACHINE_ARN`: StepFunction state machine ARN

### MediaConvert Settings

Default transcoding settings:
- Video: H.264 codec, 720p resolution, 3 Mbps bitrate
- Audio: AAC codec, 128 kbps bitrate, 48 kHz sample rate
- Container: MP4 format

## Troubleshooting

### Common Issues

1. **Permission Errors**
   - Ensure AWS CLI is configured with sufficient permissions
   - Check IAM roles have required policies attached

2. **MediaConvert Endpoint**
   - MediaConvert endpoints are region-specific
   - Ensure correct region configuration

3. **VPC Configuration**
   - Lambda functions need internet access for AWS API calls
   - Verify NAT Gateway is properly configured

### Debugging

1. **Check CloudWatch Logs**
   ```bash
   aws logs describe-log-groups --log-group-name-prefix /aws/lambda/MediaProcessingStack
   ```

2. **Monitor StepFunction Executions**
   ```bash
   aws stepfunctions list-executions --state-machine-arn <state-machine-arn>
   ```

3. **Query Workflow Status**
   ```bash
   aws dynamodb scan --table-name media-workflow-tracking
   ```

## Cost Optimization

- Lambda functions use ARM64 architecture for better price/performance
- DynamoDB uses on-demand billing
- S3 lifecycle policies for automated cleanup
- MediaConvert uses on-demand pricing

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make changes with tests
4. Ensure all tests pass and coverage meets requirements
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## Support

For issues and questions:
1. Check the troubleshooting section
2. Review CloudWatch logs
3. Open an issue in the repository
