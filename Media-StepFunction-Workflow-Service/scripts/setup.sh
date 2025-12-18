#!/bin/bash

set -e

echo "🚀 Setting up Media StepFunction Workflow Service..."

# Check prerequisites
echo "📋 Checking prerequisites..."

if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js 18.x or later."
    exit 1
fi

if ! command -v aws &> /dev/null; then
    echo "❌ AWS CLI is not installed. Please install AWS CLI."
    exit 1
fi

if ! command -v cdk &> /dev/null; then
    echo "❌ AWS CDK is not installed. Installing globally..."
    npm install -g aws-cdk
fi

# Check AWS credentials
echo "🔐 Checking AWS credentials..."
if ! aws sts get-caller-identity &> /dev/null; then
    echo "❌ AWS credentials not configured. Please run 'aws configure'."
    exit 1
fi

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Build project
echo "🔨 Building project..."
npm run build

# Run tests
echo "🧪 Running tests..."
npm test

# Check code quality
echo "🔍 Checking code quality..."
npm run lint

echo "✅ Setup complete!"
echo ""
echo "Next steps:"
echo "1. Set your AWS account and region:"
echo "   export AWS_ACCOUNT_ID=\$(aws sts get-caller-identity --query Account --output text)"
echo "   export AWS_REGION=us-east-1"
echo ""
echo "2. Bootstrap CDK (first time only):"
echo "   cdk bootstrap aws://\$AWS_ACCOUNT_ID/\$AWS_REGION"
echo ""
echo "3. Deploy the stack:"
echo "   npm run deploy"
echo ""
echo "4. Upload a test file to the input bucket to trigger the workflow!"
