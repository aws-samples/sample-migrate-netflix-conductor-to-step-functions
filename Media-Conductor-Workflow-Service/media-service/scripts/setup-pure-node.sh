#!/bin/bash

# Pure Node.js Setup (No Docker, No LocalStack)
echo "🚀 Setting up Media Conductor Workflow Service with pure Node.js..."

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Start mock AWS services
echo "🔧 Starting mock AWS services..."
npm run start:mock-aws &
MOCK_PID=$!

# Wait for mock services to start
echo "⏳ Waiting for services to start..."
sleep 5

# Setup environment
export AWS_DEFAULT_REGION=us-east-1
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_ENDPOINT_URL=http://localhost:4566

# Create mock resources
echo "📁 Creating S3 buckets..."
curl -X PUT http://localhost:4566/media-conductor-input-local
curl -X PUT http://localhost:4566/media-conductor-output-local

echo "🗄️ Creating DynamoDB table..."
curl -X POST http://localhost:4566/ \
  -H "X-Amz-Target: DynamoDB_20120810.CreateTable" \
  -H "Content-Type: application/x-amz-json-1.0" \
  -d '{"TableName":"media-conductor-workflows-local","KeySchema":[{"AttributeName":"workflowId","KeyType":"HASH"}],"AttributeDefinitions":[{"AttributeName":"workflowId","AttributeType":"S"}],"BillingMode":"PAY_PER_REQUEST"}'

echo "📨 Creating SQS queue..."
curl -X GET http://localhost:4566/queue/media-conductor-ingest-local

# Start API server
echo "🌐 Starting API server..."
npm run start:api &
API_PID=$!

# Start mock Conductor
echo "🎭 Starting mock Conductor..."
npm run start:mock-conductor &
CONDUCTOR_PID=$!

echo "✅ Pure Node.js setup complete!"
echo ""
echo "🌐 Access URLs:"
echo "  - Mock AWS: http://localhost:4566"
echo "  - API Server: http://localhost:8080"
echo "  - Mock Conductor: http://localhost:5000"
echo ""
echo "🧪 To test:"
echo "  curl http://localhost:4566/health"
echo "  curl http://localhost:8080/health"
echo ""
echo "🛑 To stop services:"
echo "  kill $MOCK_PID $API_PID $CONDUCTOR_PID"