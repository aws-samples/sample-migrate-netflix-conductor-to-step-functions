# 🎬 Media Conductor Workflow Service

[![Build Status](https://img.shields.io/badge/build-passing-brightgreen.svg)](https://github.com/your-org/media-conductor-workflow-service)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.2.2-blue.svg)](https://www.typescriptlang.org/)
[![AWS CDK](https://img.shields.io/badge/AWS%20CDK-2.108.0-orange.svg)](https://aws.amazon.com/cdk/)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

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

**Sample event-driven media processing pipeline using Netflix Conductor and AWS MediaConvert for automated proxy generation workflows.**

## 🏗️ Architecture

![Architecture Diagram](images/architecture.png)

**Complete Event-Driven Media Processing Pipeline:**

1. **Media Upload** → Manual upload to S3 vendor bucket
2. **File Copy** → EventBridge → SQS → Lambda → Media bucket
3. **Event Processing** → EventBridge → SQS → Ingest Lambda
4. **Workflow Trigger** → Lambda → Conductor API → Workflow created
5. **Task Execution** → ECS workers → MediaConvert jobs → Proxy generation
6. **Status Tracking** → DynamoDB workflow and job status

## 📁 Project Structure

```
media-service/               # Application code
├── src/
│   ├── ecs-tasks/          # ECS task definitions
│   ├── lambdas/            # Lambda functions
│   ├── types/              # TypeScript interfaces
│   ├── utils/              # Utility functions
│   ├── workers/            # Conductor workers
│   └── workflows/          # Workflow definitions
├── tests/                  # Unit and integration tests
├── scripts/                # Operational scripts
├── docker/                 # Docker configurations
└── local/                  # Local development configs

cdk/                        # Infrastructure as Code
├── bin/app.ts
└── lib/                   # CDK stack definitions
```

## 🚀 Quick Start

### Prerequisites
- Node.js 20+
- AWS CLI configured
- AWS CDK installed: `npm install -g aws-cdk`

### Installation
```bash
npm install
npm run build
```

### Deploy to AWS
```bash
# Run end-to-end tests
./media-service/scripts/run-e2e-tests.sh
```

### Local Development

#### 1. Start Local Conductor
```bash
# Start Conductor with Elasticsearch and UI
./media-service/scripts/start-conductor-local.sh

# Services available at:
# - Conductor UI: http://localhost:5000
# - Conductor API: http://localhost:8080
# - Elasticsearch: http://localhost:9200
```

#### 2. Register Workflows
```bash
# Register workflow and task definitions
./media-service/scripts/register-workflows.sh
```

#### 3. Deploy AWS Infrastructure
```bash
# Build and deploy CDK stack
npm run build
cd cdk && npm run deploy

# Outputs will include:
# - S3 buckets (vendor and media)
# - DynamoDB table
# - MediaConvert IAM role
# - ECS cluster and task definitions
# - EventBridge rules and SQS queues
```

#### 4. Start Task Workers

**JavaScript Worker:**
```bash
# Configure AWS credentials
export AWS_ACCESS_KEY_ID=your-access-key
export AWS_SECRET_ACCESS_KEY=your-secret-key
export AWS_DEFAULT_REGION=us-east-1

# Start the JavaScript worker
node media-service/src/workers/conductor-media-worker.js
```

**Java Worker:**
```bash
# Build Java worker
mvn clean package

# Run Java worker (uses default AWS credentials)
java -jar target/conductor-media-worker-1.0.0.jar
```

## 🔄 Complete Workflow Process

### Event-Driven Media Processing (`ecs_worker_workflow`)

1. **File Upload** → Upload to S3 vendor bucket triggers EventBridge
2. **File Copy** → EventBridge → SQS → Lambda copies to media bucket
3. **Workflow Trigger** → EventBridge → SQS → Ingest Lambda → Conductor workflow
4. **Media Analysis** → ECS worker extracts metadata (type, duration, format)
5. **Decision Routing** → Conductor routes based on media type:
   - Video files → `video_proxy_task`
   - Audio files → `audio_proxy_task`
6. **Proxy Generation** → ECS workers create MediaConvert jobs:
   - **video_proxy_task** → Creates 854x480 H.264/AAC proxy
   - **audio_proxy_task** → Creates AAC audio proxy
7. **Status Tracking** → DynamoDB stores workflow and job status

## 🧪 Testing

### Automated End-to-End Testing
```bash
# Run complete test suite (22 tests)
./media-service/scripts/run-e2e-tests.sh

# Test with real media files
./media-service/scripts/test-real-media.sh
```

### Manual Testing
```bash
# Upload to trigger pipeline
aws s3 cp your-video.mp4 s3://media-conductor-vendor-bucket-dev-ACCOUNT/input/

# Monitor workflow
curl "http://CONDUCTOR_URL:8080/api/workflow/search?query=workflowType:ecs_worker_workflow"

# Check outputs
aws s3 ls s3://media-conductor-output-bucket-dev-ACCOUNT/proxies/

# Check DynamoDB
aws dynamodb scan --table-name media-conductor-workflows-dev
```

### Test Results
- ✅ S3 → EventBridge → SQS → Lambda flow
- ✅ DynamoDB workflow tracking
- ✅ Conductor orchestration
- ✅ MediaConvert job execution
- ✅ Output file generation

## 🌐 Sample Deployment

### AWS Infrastructure
```bash
# Deploy complete infrastructure
cd cdk
npm run deploy

# Infrastructure includes:
# - S3 buckets with EventBridge notifications
# - EventBridge rules and SQS queues with DLQ
# - Lambda functions for event processing
# - ECS cluster with auto-scaling services
# - DynamoDB table for workflow tracking
# - MediaConvert IAM role with proper permissions
```

### Configuration
Update deployment with your AWS resources:
```bash
# MediaConvert Role ARN (created by CDK)
export MEDIACONVERT_ROLE="arn:aws:iam::YOUR_ACCOUNT:role/MediaConvertServiceRole"

# DynamoDB Table (created by CDK)
export WORKFLOW_TABLE="simple-media-workflows-dev"

# S3 Buckets (created by CDK)
export VENDOR_BUCKET="vendor-media-uploads-dev-YOUR_ACCOUNT-TIMESTAMP"
export OUTPUT_BUCKET="media-bucket-dev-YOUR_ACCOUNT-TIMESTAMP"
```

## 📊 Demonstrated Features

This sample includes:

- ✅ **Complete Event-Driven Pipeline** - S3 → EventBridge → SQS → Lambda → Conductor
- ✅ **Real Media Processing** - Tested with actual video (19.2 MiB MP4) and audio (16.9 MiB M4A) files
- ✅ **Netflix Conductor Orchestration** - Robust workflow management with retry mechanisms
- ✅ **AWS MediaConvert Integration** - Professional transcoding with proper IAM roles
- ✅ **Multi-Format Support** - Video (MP4, AVI, MOV) and Audio (MP3, M4A, WAV)
- ✅ **Auto-Scaling ECS Services** - 1-3 instances with CPU-based scaling
- ✅ **Error Handling & DLQ** - Comprehensive retry and failure management
- ✅ **Status Tracking** - Real-time workflow and job monitoring in DynamoDB
- ✅ **Security Best Practices** - IAM roles, no hardcoded credentials

## 🔧 Environment Variables

**For Local Development/Testing Only:**

| Variable                | Description                      | Required |
|-------------------------|----------------------------------|----------|
| `AWS_ACCESS_KEY_ID`     | AWS access key (local dev only)  | Yes      |
| `AWS_SECRET_ACCESS_KEY` | AWS secret key (local dev only)  | Yes      |
| `AWS_SESSION_TOKEN`     | AWS session token (if temporary) | No       |
| `AWS_DEFAULT_REGION`    | AWS region                       | Yes      |
| `CONDUCTOR_URL`         | Conductor server URL             | Yes      |
| `WORKFLOW_TABLE`        | DynamoDB workflow table          | Yes      |
| `MEDIACONVERT_ROLE`     | IAM role for MediaConvert        | Yes      |

**For Production Deployments:**
- Use IAM roles attached to ECS tasks (no manual credentials needed)
- AWS SDK automatically uses the credential chain
- Never commit credentials to source control


## 🛠️ Worker Implementation

Both `media-service/src/workers/conductor-media-worker.js` (JavaScript) and `media-service/src/workers/ConductorMediaWorker.java` (Java) implement three sample task handlers:

1. **mediaInfoHandler** - Analyzes media files and stores metadata in DynamoDB
2. **videoProxyHandler** - Creates video proxies via MediaConvert with proper error handling
3. **audioProxyHandler** - Creates audio proxies via MediaConvert with retry logic

Each handler includes:
- AWS service integration (MediaConvert, S3, DynamoDB)
- Comprehensive error handling and retry logic
- Rate limiting for API calls to prevent throttling
- Detailed logging for production monitoring

## 📚 Conductor Integration

### Workflow Definition
- **Name**: `ecs_worker_workflow`
- **Version**: 1
- **Tasks**: `media_info_task`, `video_proxy_task`, `audio_proxy_task`
- **Decision Logic**: Routes based on media type with retry mechanisms

### Task Configuration
- **Timeout**: 300 seconds
- **Retry**: 3 attempts with exponential backoff
- **Rate Limiting**: Built-in delays to prevent MediaConvert throttling

## 🔒 Security Features Demonstrated

This sample demonstrates:

- **IAM Roles**: Least privilege access with MediaConvert service role
- **S3 Security**: Bucket policies and encryption at rest
- **DynamoDB**: Encryption at rest with TTL for data lifecycle
- **EventBridge/SQS**: Dead letter queues for failed message handling
- **No Hardcoded Credentials**: Uses environment variables and IAM roles

**Note:** Additional security hardening is required for production use. Consult with your security team.

## 📈 Monitoring & Observability

- **CloudWatch Logs**: ECS task and Lambda function logging
- **DynamoDB Tracking**: Real-time workflow status monitoring
- **MediaConvert Jobs**: Job status and progress tracking
- **Conductor UI**: Visual workflow monitoring at http://localhost:5000

## 🚀 Deployment Commands

```bash
# Complete deployment
npm run build
cd cdk && npm run deploy

# Start local development
./media-service/scripts/start-conductor-local.sh
./media-service/scripts/register-workflows.sh

# Choose your preferred implementation:
node media-service/src/workers/conductor-media-worker.js  # JavaScript
# OR
java -jar target/conductor-media-worker-1.0.0.jar  # Java

# Test the pipeline
aws s3 cp test-video.mp4 s3://your-vendor-bucket/
```

## 📄 License

MIT License

---