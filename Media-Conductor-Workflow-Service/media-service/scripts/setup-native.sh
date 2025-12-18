#!/bin/bash

# Native Local Setup (No Docker Required)
echo "🚀 Setting up Media Conductor Workflow Service natively..."

# Install LocalStack via pipx
echo "📦 Installing LocalStack..."
if ! command -v pipx &> /dev/null; then
    echo "Installing pipx..."
    brew install pipx
fi
pipx install localstack --include-deps
pipx install awscli-local --force

# Start LocalStack in background
echo "🔧 Starting LocalStack..."
export SERVICES=s3,sqs,dynamodb,lambda,apigateway,events
export DEBUG=1
localstack start -d

# Wait for LocalStack to be ready
echo "⏳ Waiting for LocalStack to start..."
sleep 15

# Setup AWS credentials
export AWS_DEFAULT_REGION=us-east-1
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test

# Create S3 buckets
echo "📁 Creating S3 buckets..."
awslocal s3 mb s3://media-conductor-input-local
awslocal s3 mb s3://media-conductor-output-local

# Create DynamoDB table
echo "🗄️ Creating DynamoDB table..."
awslocal dynamodb create-table \
    --table-name media-conductor-workflows-local \
    --attribute-definitions AttributeName=workflowId,AttributeType=S \
    --key-schema AttributeName=workflowId,KeyType=HASH \
    --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5

# Create SQS queue
echo "📨 Creating SQS queue..."
awslocal sqs create-queue --queue-name media-conductor-ingest-local

# Start simple HTTP server for API endpoints
echo "🌐 Starting API server..."
npm run start:api &

echo "✅ Native setup complete!"
echo ""
echo "🌐 Access URLs:"
echo "  - LocalStack: http://localhost:4566"
echo "  - API Server: http://localhost:3000"
echo ""
echo "🧪 To test:"
echo "  export AWS_ENDPOINT_URL=http://localhost:4566"
echo "  npm test"