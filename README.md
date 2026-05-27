# Conductor to Step Functions Migration

[![TypeScript](https://img.shields.io/badge/TypeScript-5.2.2-blue.svg)](https://www.typescriptlang.org/)
[![AWS CDK](https://img.shields.io/badge/AWS%20CDK-2.108.0-orange.svg)](https://aws.amazon.com/cdk/)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

## ⚠️ Important: Sample Code for Educational Purposes

**This repository contains sample code provided for educational and demonstration purposes only.**

This code is NOT intended for production use without additional security hardening, testing, and review. Before deploying to production environments, you must:

- Conduct a thorough security review with your organization's security team
- Perform comprehensive testing including penetration testing
- Implement additional security controls based on your specific requirements
- Follow the [AWS Well-Architected Framework](https://aws.amazon.com/architecture/well-architected/)
- Review and implement [AWS Security Best Practices](https://aws.amazon.com/security/best-practices/)
- Consider engaging AWS Professional Services for production deployments

This repository demonstrates migration patterns from Netflix Conductor to AWS Step Functions and should be adapted to meet your organization's specific security, compliance, and operational requirements.

---

## Overview

This repository demonstrates the migration path from Netflix Conductor to AWS Step Functions for media processing workflows. By comparing both implementations side-by-side, you'll understand why AWS Step Functions offers a more scalable, cost-effective, and maintainable solution for workflow orchestration on AWS.

Both implementations showcase event-driven architectures for automated video/audio transcoding using AWS MediaConvert, allowing you to see the same workflow implemented with different orchestration engines.
## Architecture
Here is the side by side event driven architectures for Netflix Conductor and AWS Step Functions

![Architecture Diagram](images/architecture.png)

## 📁 Repository Structure

```
NetflixConductorToAWSStepFunctionMigration/
├── Media-Conductor-Workflow-Service/    # Netflix Conductor implementation
├── Media-StepFunction-Workflow-Service/ # AWS Step Functions implementation
└── README.md                            # This file
```
## 🎯 Projects

### 1. Media Conductor Workflow Service

**Path**: `Media-Conductor-Workflow-Service/`

Event-driven media processing pipeline using **Netflix Conductor** for workflow orchestration.

**Key Features:**
- Netflix Conductor for complex workflow orchestration
- ECS-based worker architecture
- Flexible task routing and retry mechanisms
- Visual workflow monitoring via Conductor UI
- Support for long-running workflows
- Dynamic task scheduling

**Best For:**
- Complex multi-step workflows with conditional logic
- Scenarios requiring human-in-the-loop approvals
- Long-running processes (hours/days)
- Teams familiar with Netflix Conductor
- Microservices architectures with distributed workers

**Tech Stack:**
- Netflix Conductor (workflow engine)
- AWS ECS (worker containers)
- AWS Lambda (event processing)
- AWS MediaConvert (transcoding)
- Amazon DynamoDB (state tracking)
- Amazon EventBridge (event routing)

[📖 Full Documentation →](Media-Conductor-Workflow-Service/README.md)

---

### 2. Media StepFunction Workflow Service

**Path**: `Media-StepFunction-Workflow-Service/`

Serverless media processing pipeline using **AWS Step Functions** for workflow orchestration.

**Key Features:**
- AWS Step Functions for serverless orchestration
- Lambda-based processing (no container management)
- Native AWS service integrations
- Built-in error handling and retries
- Visual workflow designer in AWS Console
- Pay-per-execution pricing model

**Best For:**
- Serverless-first architectures
- Standard AWS service integrations
- Cost-sensitive workloads (pay-per-use)
- Teams preferring AWS-native solutions
- Workflows with predictable execution patterns

**Tech Stack:**
- AWS Step Functions (workflow engine)
- AWS Lambda (serverless compute)
- AWS MediaConvert (transcoding)
- Amazon DynamoDB (state tracking)
- Amazon EventBridge (event routing)
- AWS CDK (infrastructure as code)

[📖 Full Documentation →](Media-StepFunction-Workflow-Service/README.md)

---

## 🔄 Why Migrate from Conductor to Step Functions?

This repository demonstrates a practical migration pattern from Netflix Conductor to AWS Step Functions. Organizations are increasingly choosing Step Functions for workflow orchestration due to significant advantages in cost, operational overhead, and AWS-native integration.

**For detailed migration guidance, business case analysis, and cost comparisons, see the [companion blog post](https://aws.amazon.com/blogs/migration/).**

### Key Technical Differences

**Conductor (Self-Hosted):**
- Requires infrastructure management (ECS, RDS, Elasticsearch)
- Custom HTTP workers for AWS service integration
- Manual scaling and high availability configuration
- Community support

**Step Functions (AWS-Managed):**
- Fully managed serverless orchestration
- Native integration with 200+ AWS services
- Automatic scaling and 99.99% availability SLA
- Pay-per-use pricing model

| Feature | Conductor | Step Functions |
|---------|-----------|----------------|
| **Deployment** | Self-hosted (ECS, RDS, Elasticsearch) | Fully managed AWS service |
| **AWS Integration** | Custom HTTP workers | Native (200+ services) |
| **Scaling** | Manual configuration | Automatic |
| **Error Handling** | Manual retry configuration | Built-in Retry/Catch/Fallback |
| **Monitoring** | Conductor UI + CloudWatch | AWS Console + CloudWatch + X-Ray |

### Step Functions Workflow Types

Step Functions offers two workflow types optimized for different use cases:

| Feature | Standard Workflows | Express Workflows |
|---------|-----------|-------------|
| **Max Duration** | Up to 1 year | Up to 5 minutes |
| **Execution Rate** | 2,000 per second | 100,000+ per second |
| **Execution History** | Full history with Step Functions API | CloudWatch Logs only |
| **Execution Semantics** | Exactly-once | At-least-once |
| **Pricing Model** | Per state transition | Per execution duration + memory |
| **Best For** | Long-running processes, audit trails, complex orchestrations | High-volume event processing, IoT, streaming data, API orchestration |

### Migration Approach

This repository demonstrates the migration by implementing the same media processing workflow in both orchestration engines:

1. **Compare Implementations**: Review both `Media-Conductor-Workflow-Service/` and `Media-StepFunction-Workflow-Service/`
2. **Understand Mappings**: See how Conductor tasks map to Step Functions states
3. **Deploy Side-by-Side**: Run both implementations to compare behavior
4. **Evaluate Results**: Compare operational complexity, costs, and maintainability

**For detailed migration strategy, timeline, and business case, see the [companion blog post](https://aws.amazon.com/blogs/migration/).**

---

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ or 20+
- AWS CLI configured with appropriate credentials
- AWS CDK v2 installed: `npm install -g aws-cdk`
- Docker (for Conductor local development)

### Choose Your Implementation

#### Option 1: Start with Conductor
```bash
cd Media-Conductor-Workflow-Service
npm install
npm run build

# Start local Conductor
./media-service/scripts/start-conductor-local.sh

# Deploy to AWS
cd cdk && npm run deploy
```

#### Option 2: Start with Step Functions
```bash
cd Media-StepFunction-Workflow-Service
npm install
npm run build

# Deploy to AWS
npm run deploy
```

#### Option 3: Deploy Both (Comparison)
```bash
# Deploy Conductor implementation
cd Media-Conductor-Workflow-Service/cdk
npm install && npm run deploy

# Deploy Step Functions implementation
cd ../../Media-StepFunction-Workflow-Service
npm install && npm run deploy
```

---

## 📊 Common Architecture Components

Both implementations share these AWS services:

- **Amazon S3**: Input/output media storage
- **AWS MediaConvert**: Video/audio transcoding
- **Amazon DynamoDB**: Workflow state tracking
- **Amazon EventBridge**: Event-driven triggers
- **Amazon SQS**: Message queuing with DLQ
- **AWS IAM**: Least privilege access control
- **Amazon CloudWatch**: Logging and monitoring

---

## 🧪 Testing

### Conductor Implementation
```bash
cd Media-Conductor-Workflow-Service
./media-service/scripts/run-e2e-tests.sh
```

### Step Functions Implementation
```bash
cd Media-StepFunction-Workflow-Service
npm test
npm run test:coverage
```

---

## 💰 Cost Considerations

**Conductor**: Requires 24/7 infrastructure (ECS, RDS, Elasticsearch) regardless of workflow volume

**Step Functions**: Pay-per-use model - costs scale with actual workflow executions

**For detailed cost analysis and ROI calculations, see the [companion blog post](https://aws.amazon.com/blogs/migration/).**

---

## 📈 Monitoring & Observability

### Conductor Monitoring
- Conductor UI: http://localhost:5000 (local)
- CloudWatch Logs: ECS tasks and Lambda functions
- DynamoDB: Workflow status table
- EventBridge: Workflow events

### Step Functions Monitoring
- AWS Console: Step Functions execution history
- CloudWatch Logs: Lambda function logs
- DynamoDB: Workflow status table
- EventBridge: Workflow events
- X-Ray: Distributed tracing (optional)

---

## 🔒 Security Considerations

Both implementations demonstrate security best practices:

- ✅ IAM roles with least privilege access
- ✅ S3 bucket encryption (SSE-S3 or KMS)
- ✅ DynamoDB encryption at rest
- ✅ SQS encryption with KMS
- ✅ No hardcoded credentials
- ✅ VPC isolation for compute resources
- ✅ Dead letter queues for error handling

**Note**: Additional security hardening is required for production deployments. Consult with your security team.

---

## 🎓 Getting Started

**New to workflow orchestration?**
1. Start with the Step Functions implementation (`Media-StepFunction-Workflow-Service/`)
2. Review the architecture and Lambda functions
3. Deploy and test with sample media files
4. Explore the Conductor implementation for comparison

**Migrating from Conductor?**
1. Review both implementations side-by-side
2. Compare workflow definitions and task mappings
3. Identify patterns in your existing workflows
4. See the [companion blog post](https://aws.amazon.com/blogs/migration/) for migration strategy

---

## 🤖 Amazon Q Developer Prompts

We used Amazon Q Developer to accelerate development of both implementations. See the full prompts that shaped each solution, including architecture specifications, code standards, and security requirements:

📄 **[Amazon Q Prompts](./AMAZON_Q_PROMPTS.md)**

---

## 📚 Additional Resources
- [Netflix Conductor Documentation](https://conductor.netflix.com/)
- [AWS CDK Documentation](https://docs.aws.amazon.com/cdk/)
- [Migration Blog Post](https://aws.amazon.com/blogs/migration/)

### Related Projects
- [Netflix Conductor OSS](https://github.com/Netflix/conductor)
- [AWS CDK Examples](https://github.com/aws-samples/aws-cdk-examples)
- [AWS Step Functions Workflows Collection](https://serverlessland.com/workflows)

### Blog Posts
- [Migrating from Netflix Conductor to AWS Step Functions](#)
- [Event-Driven Media Processing on AWS](#)
- [Best Practices for AWS MediaConvert](#)

---

## 🤝 Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make changes with appropriate tests
4. Ensure all tests pass
5. Submit a pull request

---

## 📄 License

MIT License - See LICENSE file for details

---

## 🆘 Support

For issues and questions:

1. Check the project-specific README files
2. Review CloudWatch logs for errors
3. Consult the troubleshooting sections
4. Open an issue in the repository

---

**Last Updated**: January 2025  
**Maintained By**: AWS Professional Services  
**Status**: Sample Code for Educational Purposes

### Conductor Implementation
```bash
cd Media-Conductor-Workflow-Service
./media-service/scripts/run-e2e-tests.sh
```

### Step Functions Implementation
```bash
cd Media-StepFunction-Workflow-Service
npm test
npm run test:coverage
```

---

## 📈 Monitoring & Observability

### Conductor Monitoring
- Conductor UI: http://localhost:5000 (local)
- CloudWatch Logs: ECS tasks and Lambda functions
- DynamoDB: Workflow status table
- EventBridge: Workflow events

### Step Functions Monitoring
- AWS Console: Step Functions execution history
- CloudWatch Logs: Lambda function logs
- DynamoDB: Workflow status table
- EventBridge: Workflow events
- X-Ray: Distributed tracing (optional)

---

## 🔒 Security Considerations

Both implementations demonstrate security best practices:

- ✅ IAM roles with least privilege access
- ✅ S3 bucket encryption (SSE-S3 or KMS)
- ✅ DynamoDB encryption at rest
- ✅ SQS encryption with KMS
- ✅ No hardcoded credentials
- ✅ VPC isolation for compute resources
- ✅ Dead letter queues for error handling

**Note**: Additional security hardening is required for production deployments. Consult with your security team.

---

## 💰 Cost Comparison: Step Functions Saves 70-80%

### Conductor Implementation (Legacy)
- **Fixed Costs**: $200-500/month (24/7 infrastructure)
  - ECS cluster: $150-300/month
  - Conductor server: $50-100/month
  - NAT Gateway: $30-50/month
- **Variable Costs**: MediaConvert jobs, Lambda invocations, data transfer
- **Total**: $200-500/month baseline + transcoding costs
- **Scaling**: Costs increase with capacity planning, not actual usage

### Step Functions Implementation (Recommended)
- **Fixed Costs**: $10-30/month (minimal infrastructure)
  - DynamoDB: $5-10/month
  - S3 storage: $5-10/month
  - CloudWatch Logs: $5-10/month
- **Variable Costs**: Step Functions executions, Lambda invocations, MediaConvert jobs
- **Total**: $50-150/month baseline + transcoding costs
- **Scaling**: Costs scale linearly with actual usage

### Real-World Savings Example

**Scenario**: 10,000 workflows/month, average 5 steps per workflow

| Cost Component | Conductor | Step Functions | Savings |
|----------------|-----------|----------------|----------|
| Infrastructure | $400/month | $20/month | **$380/month** |
| Compute | $150/month | $50/month | **$100/month** |
| Orchestration | $0 (self-hosted) | $25/month | -$25/month |
| **Total** | **$550/month** | **$95/month** | **$455/month (83%)** |

**Annual Savings**: $5,460 + reduced operational costs (engineer time)

**Note**: Actual costs depend on workflow volume. Step Functions becomes increasingly cost-effective as workloads vary.

---

## 📚 Additional Resources

### Documentation
- [Netflix Conductor Documentation](https://conductor.netflix.com/)
- [AWS Step Functions Documentation](https://docs.aws.amazon.com/step-functions/)
- [AWS MediaConvert Documentation](https://docs.aws.amazon.com/mediaconvert/)
- [AWS Well-Architected Framework](https://aws.amazon.com/architecture/well-architected/)

### Related Projects
- [Netflix Conductor OSS](https://github.com/Netflix/conductor)
- [AWS CDK Examples](https://github.com/aws-samples/aws-cdk-examples)
- [AWS Step Functions Workflows Collection](https://serverlessland.com/workflows)

### Blog Posts
- [Migrating from Netflix Conductor to AWS Step Functions](#)
- [Event-Driven Media Processing on AWS](#)
- [Best Practices for AWS MediaConvert](#)

---

## 🤝 Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make changes with appropriate tests
4. Ensure all tests pass
5. Submit a pull request

---

## 📄 License

MIT License - See LICENSE file for details

---

## 🆘 Support

For issues and questions:

1. Check the project-specific README files
2. Review CloudWatch logs for errors
3. Consult the troubleshooting sections
4. Open an issue in the repository

---

## 🎓 Learning Path

**New to workflow orchestration?**
1. ✅ **Start with Step Functions** (recommended for 95% of use cases)
2. Understand AWS-native patterns and service integrations
3. Explore Conductor only if you have specific requirements Step Functions can't meet

**Migrating from Conductor?**
1. Review both implementations side-by-side in this repository
2. Identify workflow patterns in your system
3. Map Conductor tasks to Step Functions states (usually 1:1)
4. Follow the proven 9-week migration strategy above
5. Realize 70-80% cost savings and eliminate operational overhead

**When to Choose Step Functions** (Recommended):
- ✅ Standard workflow orchestration needs
- ✅ AWS-native architectures
- ✅ Cost-sensitive workloads
- ✅ Teams wanting to minimize operational overhead
- ✅ Workflows with predictable patterns
- ✅ Need for fast deployment and iteration

**When Conductor Might Be Considered** (Edge Cases):
- Complex workflows requiring custom logic beyond ASL capabilities
- Existing heavy investment in Conductor infrastructure
- Multi-cloud orchestration requirements
- Specific features not available in Step Functions

**Reality Check**: Most organizations find Step Functions meets 95%+ of their workflow needs while providing significant cost and operational benefits.

---

**Last Updated**: January 2025  
**Maintained By**: AWS Professional Services  
**Status**: Sample Code for Educational Purposes
