#!/bin/bash

set -e

echo "🚀 Deploying Media StepFunction Workflow Service..."

# Validate prerequisites
if ! command -v aws &> /dev/null; then
    echo "❌ AWS CLI is not installed"
    exit 1
fi

if ! command -v cdk &> /dev/null; then
    echo "❌ AWS CDK is not installed"
    exit 1
fi

# Check AWS credentials
if ! aws sts get-caller-identity &> /dev/null; then
    echo "❌ AWS credentials not configured"
    exit 1
fi

# Set environment variables
export AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export AWS_REGION=${AWS_REGION:-us-east-1}

echo "📋 Deployment Details:"
echo "   Account: $AWS_ACCOUNT_ID"
echo "   Region: $AWS_REGION"

# Build project
echo "🔨 Building project..."
npm run build

# Run tests
echo "🧪 Running tests..."
npm test

# Synthesize CloudFormation
echo "📄 Synthesizing CloudFormation template..."
npm run synth

# Deploy stack
echo "🚀 Deploying stack..."
npm run deploy

echo "✅ Deployment complete!"
echo ""
echo "📊 Stack Outputs:"
aws cloudformation describe-stacks --stack-name MediaProcessingStack --query 'Stacks[0].Outputs' --output table

echo ""
echo "🎯 Next Steps:"
echo "1. Upload a test media file to the input bucket"
echo "2. Monitor the workflow in the AWS Console"
echo "3. Check the output bucket for processed files"
