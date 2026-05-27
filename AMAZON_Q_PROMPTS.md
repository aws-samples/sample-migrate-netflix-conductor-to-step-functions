# Amazon Q Developer Prompts

We used [Amazon Q Developer](https://aws.amazon.com/q/developer/) to accelerate development of both the Netflix Conductor and AWS Step Functions implementations. Below are the prompts that shaped each solution.

---

## Netflix Conductor: Media-Conductor-Workflow-Service

```
Create a comprehensive media processing orchestration platform called
"Media-Conductor-Workflow-Service" with the following requirements:

ARCHITECTURE:
- Netflix Conductor for workflow orchestration
- AWS MediaConvert for video/audio transcoding
- AWS Lambda functions for serverless processing
- Amazon S3 for media storage (input/output buckets)
- Amazon EventBridge for event routing
- Amazon SQS for message queuing with DLQ
- Amazon DynamoDB for workflow state tracking
- Amazon ECS for containerized Conductor service
- API Gateway for REST endpoints

PROJECT STRUCTURE:
- TypeScript/Node.js 20+ implementation
- AWS CDK v2 for Infrastructure as Code
- Docker Compose for local development
- LocalStack for AWS service emulation
- Complete test suite (unit + integration)

CORE COMPONENTS:
1. Lambda Functions:
   - ingest-listener.ts: Process S3 upload events
   - media-info-task.ts: Extract media metadata
   - mediaconvert-task.ts: Create transcoding jobs
   - workflow-completion.ts: Handle job completion

2. Workflow Definition:
   - JSON-based Conductor workflow for media processing pipeline
   - Error handling and retry logic
   - Status tracking and notifications

3. Infrastructure:
   - CDK stack with all AWS resources
   - IAM roles with least privilege
   - VPC with private subnets for ECS
   - S3 bucket encryption and policies

4. Local Development:
   - Docker services for Conductor, LocalStack, DynamoDB
   - Setup scripts and development tools
   - Local testing capabilities

FEATURES:
- Event-driven processing triggered by S3 uploads
- Automatic media format detection and transcoding
- Real-time workflow monitoring and status tracking
- Comprehensive error handling and dead letter queues
- Security best practices (encryption, IAM, VPC isolation)
- Complete documentation with architecture diagrams

Include package.json with all dependencies, npm scripts for
build/test/deploy, and comprehensive README with setup instructions.
```

---

## AWS Step Functions: Media-StepFunction-Workflow-Service

```
Create a comprehensive media processing orchestration platform called
"Media-StepFunction-Workflow-Service" with the following requirements:

ARCHITECTURE:
- AWS Step Functions for workflow orchestration
- AWS MediaConvert for video/audio transcoding
- AWS Lambda functions for serverless processing
- Amazon S3 for media storage (input/output buckets)
- Amazon EventBridge for event routing
- Amazon SQS for message queuing with DLQ
- Amazon DynamoDB for workflow state tracking
- VPC with private subnets for Lambda functions
- KMS encryption for data at rest

PROJECT STRUCTURE:
- TypeScript/Node.js 20+ implementation
- AWS CDK v2 for Infrastructure as Code
- Complete test suite (unit + integration)
- ESLint + Prettier for code quality

CORE COMPONENTS:
1. Lambda Functions:
   - ingest-listener.ts: Process S3 upload events and initiate Step Functions
   - media-info-task.ts: Extract media metadata using ffprobe
   - mediaconvert-task.ts: Create MediaConvert transcoding jobs
   - workflow-completion.ts: Handle job completion and publish events

2. Step Functions State Machine:
   - JSON-based state machine definition for media processing pipeline
   - Error handling with retry logic and catch states
   - Status tracking via DynamoDB integration
   - EventBridge notifications for state changes

3. Infrastructure (CDK Stack):
   - S3 buckets (input/output) with KMS encryption and event notifications
   - DynamoDB table for workflow tracking with GSI
   - Step Functions state machine with IAM execution role
   - Lambda functions with ARM64 architecture
   - IAM roles with least privilege policies
   - VPC with private subnets and NAT Gateway
   - EventBridge custom event bus
   - SQS queues with DLQ for error handling

4. Development Tools:
   - npm scripts for build/test/deploy/lint
   - Jest configuration with 80% coverage threshold
   - TypeScript strict mode configuration

FEATURES:
- Event-driven processing triggered by S3 uploads
- Automatic media format detection and transcoding
- Real-time workflow monitoring via Step Functions console
- Comprehensive error handling with DLQ and retry logic
- Security best practices (KMS encryption, least privilege IAM, VPC isolation)
- Complete documentation with architecture diagrams in README
- Structured CloudWatch logging for observability

CONSTRAINTS:
- Strict TypeScript with AWS SDK v3 modular imports
- All data encrypted at rest with customer-managed KMS keys
- Least privilege IAM (specific actions and resources, no wildcards)
- 80%+ test coverage with error and edge case scenarios
- Use NodejsFunction CDK construct for Lambda bundling
```

---

## Tips for Using These Prompts

1. **Be specific about architecture** — listing exact AWS services and their roles eliminates ambiguity
2. **Include security upfront** — mentioning encryption, least privilege, and VPC isolation ensures they're baked in from the start
3. **Name your files** — specifying exact filenames gives you predictable project structure
4. **Set quality thresholds** — coverage targets and strict mode produce testable, typed code
5. **Keep it balanced** — both prompts follow the same structure (architecture → components → features → constraints) for consistency

---

## Related

- [Netflix Conductor Implementation](./Media-Conductor-Workflow-Service/)
- [AWS Step Functions Implementation](./Media-StepFunction-Workflow-Service/)
- [Blog Post: Replacing Netflix Conductor with AWS Step Functions](https://aws.amazon.com/blogs/migration/)
