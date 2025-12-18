#!/bin/bash

echo "🧪 Running End-to-End Tests..."

# Test 1: Health checks
echo "1️⃣ Testing service health..."
curl -s http://localhost:4566/health | grep -q "available" && echo "✅ Mock AWS healthy" || echo "❌ Mock AWS failed"
curl -s http://localhost:4000/health | grep -q "healthy" && echo "✅ API Server healthy" || echo "❌ API Server failed"

# Test 2: S3 operations
echo "2️⃣ Testing S3 operations..."
curl -s -X PUT http://localhost:4566/test-bucket && echo "✅ S3 bucket created" || echo "❌ S3 bucket creation failed"

# Test 3: DynamoDB operations
echo "3️⃣ Testing DynamoDB operations..."
DYNAMO_RESULT=$(curl -s -X POST http://localhost:4566/ \
  -H "X-Amz-Target: DynamoDB_20120810.PutItem" \
  -H "Content-Type: application/x-amz-json-1.0" \
  -d '{"TableName":"media-conductor-workflows-local","Item":{"workflowId":{"S":"test-123"}}}')
echo "$DYNAMO_RESULT" | grep -q "{}" && echo "✅ DynamoDB write successful" || echo "❌ DynamoDB write failed"

# Test 4: Media Info API
echo "4️⃣ Testing Media Info API..."
MEDIA_INFO_RESULT=$(curl -s -X POST http://localhost:4000/media-info \
  -H "Content-Type: application/json" \
  -d '{"workflowId":"test-123","mediaFile":{"bucket":"test","key":"video.mp4","size":1000}}')
echo "$MEDIA_INFO_RESULT" | grep -q "status" && echo "✅ Media Info API working" || echo "❌ Media Info API failed"

# Test 5: Real Conductor workflow
echo "5️⃣ Testing real Conductor workflow..."
# Check if real Conductor is running
if curl -s http://localhost:8080/health | grep -q 'healthy'; then
  # Register workflow definition (ignore if already exists)
  curl -s -X POST http://localhost:8080/api/metadata/workflow \
    -H "Content-Type: application/json" \
    -d @src/workflows/media-processing-workflow.json > /dev/null 2>&1
  
  # Start workflow
  WORKFLOW_ID=$(curl -s -X POST http://localhost:8080/api/workflow \
    -H "Content-Type: application/json" \
    -d '{
      "name": "media_processing_workflow",
      "correlationId": "test-correlation-123",
      "input": {
        "workflowId": "test-workflow-123",
        "mediaFile": {
          "bucket": "test-bucket",
          "key": "test-video.mp4",
          "size": 1024000
        },
        "apiEndpoint": "http://192.168.1.232:4000",
        "outputBucket": "output",
        "outputPrefix": "processed/"
      }
    }')
  
  if [[ "$WORKFLOW_ID" =~ ^[0-9a-f-]{36}$ ]]; then
    echo "✅ Real Conductor workflow started: $WORKFLOW_ID"
    
    # Wait for workflow to complete
    sleep 10
    
    # Check workflow completion status
    WORKFLOW_STATUS=$(curl -s http://localhost:8080/api/workflow/$WORKFLOW_ID)
    if echo "$WORKFLOW_STATUS" | grep -q '"status":"COMPLETED"'; then
      echo "✅ Real Conductor workflow completed successfully"
    elif echo "$WORKFLOW_STATUS" | grep -q '"status":"FAILED"'; then
      echo "❌ Real Conductor workflow failed"
    else
      echo "⚠️ Real Conductor workflow still running or unknown status"
    fi
  else
    echo "❌ Real Conductor workflow failed: $WORKFLOW_ID"
  fi
else
  echo "⚠️ Real Conductor not running on port 8080 - check Docker services"
fi

# Test 6: Unit tests
echo "6️⃣ Running unit tests..."
npm test --silent && echo "✅ Unit tests passed" || echo "❌ Unit tests failed"

echo "🎯 End-to-End Test Complete!"