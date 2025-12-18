#!/bin/bash

# Configure AWS credentials before running
# export AWS_ACCESS_KEY_ID="your-access-key"
# export AWS_SECRET_ACCESS_KEY="your-secret-key"
export AWS_DEFAULT_REGION="us-east-1"

ACCOUNT_ID="${AWS_ACCOUNT_ID:-$(aws sts get-caller-identity --query Account --output text 2>/dev/null)}"

if [ -z "$ACCOUNT_ID" ]; then
    echo "❌ Could not determine AWS account ID"
    echo "   Set AWS_ACCOUNT_ID environment variable or configure AWS CLI"
    exit 1
fi

BUCKET="media-conductor-vendor-bucket-dev-${ACCOUNT_ID}"
OUTPUT_BUCKET="media-conductor-output-bucket-dev-${ACCOUNT_ID}"
TABLE="media-conductor-workflows-dev"
TIMESTAMP=$(date +%s)

echo "🎬 REAL MEDIA FILE TESTING"
echo "=========================="

# Test 1: Video File
echo -e "\n📹 TEST 1: VIDEO FILE"
echo "--------------------"
VIDEO_KEY="input/test-video-${TIMESTAMP}.mp4"

if [ -f "test-files/test-video.mp4" ]; then
    echo "Uploading test video..."
    aws s3 cp test-files/test-video.mp4 s3://$BUCKET/$VIDEO_KEY
    VIDEO_WORKFLOW_ID=$(aws logs tail /aws/lambda/media-conductor-ingest-listener-dev --since 30s --format short 2>/dev/null | grep "Created workflow for ID" | tail -1 | awk '{print $NF}')
    
    echo "Waiting 60 seconds for processing..."
    sleep 60
    
    echo -e "\n✓ DynamoDB Record:"
    aws dynamodb scan --table-name $TABLE --filter-expression "contains(mediaFile.#key, :key)" --expression-attribute-names '{"#key":"key"}' --expression-attribute-values '{":key":{"S":"test-video"}}' --query 'Items[0].{WorkflowId:workflowId.S,Status:status.S,MediaFile:mediaFile.M.key.S}' --output table
    
    echo -e "\n✓ MediaConvert Jobs:"
    aws mediaconvert describe-endpoints --query 'Endpoints[0].Url' --output text | xargs -I {} aws mediaconvert list-jobs --endpoint-url {} --max-results 5 --query 'Jobs[?contains(Settings.Inputs[0].FileInput, `test-video`)].{Id:Id,Status:Status,Created:CreatedAt}' --output table
    
    echo -e "\n✓ Output Files:"
    aws s3 ls s3://$OUTPUT_BUCKET/ --recursive | grep -i "test-video" || echo "No output files yet"
else
    echo "❌ test-files/test-video.mp4 not found, creating sample..."
    mkdir -p test-files
    ffmpeg -f lavfi -i testsrc=duration=5:size=640x480:rate=30 -f lavfi -i sine=frequency=1000:duration=5 test-files/test-video.mp4 2>/dev/null || echo "ffmpeg not available, skipping video test"
fi

# Test 2: Audio File
echo -e "\n🎵 TEST 2: AUDIO FILE"
echo "--------------------"
AUDIO_KEY="input/test-audio-${TIMESTAMP}.mp3"

if [ -f "test-files/test-audio.mp3" ]; then
    echo "Uploading test audio..."
    aws s3 cp test-files/test-audio.mp3 s3://$BUCKET/$AUDIO_KEY
    
    echo "Waiting 60 seconds for processing..."
    sleep 60
    
    echo -e "\n✓ DynamoDB Record:"
    aws dynamodb scan --table-name $TABLE --filter-expression "contains(mediaFile.#key, :key)" --expression-attribute-names '{"#key":"key"}' --expression-attribute-values '{":key":{"S":"test-audio"}}' --query 'Items[0].{WorkflowId:workflowId.S,Status:status.S,MediaFile:mediaFile.M.key.S}' --output table
    
    echo -e "\n✓ MediaConvert Jobs:"
    aws mediaconvert describe-endpoints --query 'Endpoints[0].Url' --output text | xargs -I {} aws mediaconvert list-jobs --endpoint-url {} --max-results 5 --query 'Jobs[?contains(Settings.Inputs[0].FileInput, `test-audio`)].{Id:Id,Status:Status,Created:CreatedAt}' --output table
    
    echo -e "\n✓ Output Files:"
    aws s3 ls s3://$OUTPUT_BUCKET/ --recursive | grep -i "test-audio" || echo "No output files yet"
else
    echo "❌ test-files/test-audio.mp3 not found, creating sample..."
    mkdir -p test-files
    ffmpeg -f lavfi -i sine=frequency=1000:duration=5 test-files/test-audio.mp3 2>/dev/null || echo "ffmpeg not available, skipping audio test"
fi

echo -e "\n📊 SUMMARY"
echo "=========="
echo "✓ Check DynamoDB table: $TABLE"
echo "✓ Check MediaConvert jobs in console"
echo "✓ Check output bucket: s3://$OUTPUT_BUCKET/"
echo -e "\n✅ Test complete"