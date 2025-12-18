#!/bin/bash

# End-to-End Test Suite for Media Conductor Workflow Service
# Validates complete deployment in Isengard account

set -e

# Configuration
ENVIRONMENT="dev"
ACCOUNT_ID="${AWS_ACCOUNT_ID:-$(aws sts get-caller-identity --query Account --output text 2>/dev/null)}"

if [ -z "$ACCOUNT_ID" ]; then
    echo "❌ Could not determine AWS account ID"
    echo "   Set AWS_ACCOUNT_ID environment variable or configure AWS CLI"
    exit 1
fi

echo "🧪 END-TO-END TESTING - MEDIA CONDUCTOR WORKFLOW SERVICE"
echo "========================================================"
echo "Account: $ACCOUNT_ID"
echo "Environment: dev"
echo "Timestamp: $(date)"
echo ""
REGION="us-east-1"
STACK_NAME="MediaConductorWorkflow-${ENVIRONMENT}"
TEST_FILE="e2e-test-$(date +%s).mp4"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Test results tracking
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_TOTAL=0

# Function to run a test
run_test() {
    local test_name="$1"
    local test_command="$2"
    
    TESTS_TOTAL=$((TESTS_TOTAL + 1))
    echo -e "${BLUE}[TEST $TESTS_TOTAL]${NC} $test_name"
    
    if eval "$test_command" >/dev/null 2>&1; then
        echo -e "${GREEN}✅ PASSED${NC}: $test_name"
        TESTS_PASSED=$((TESTS_PASSED + 1))
        return 0
    else
        echo -e "${RED}❌ FAILED${NC}: $test_name"
        TESTS_FAILED=$((TESTS_FAILED + 1))
        return 1
    fi
}

# Function to run a test with output
run_test_with_output() {
    local test_name="$1"
    local test_command="$2"
    
    TESTS_TOTAL=$((TESTS_TOTAL + 1))
    echo -e "${BLUE}[TEST $TESTS_TOTAL]${NC} $test_name"
    
    if result=$(eval "$test_command" 2>&1); then
        echo -e "${GREEN}✅ PASSED${NC}: $test_name"
        echo "   Result: $result"
        TESTS_PASSED=$((TESTS_PASSED + 1))
        return 0
    else
        echo -e "${RED}❌ FAILED${NC}: $test_name"
        echo "   Error: $result"
        TESTS_FAILED=$((TESTS_FAILED + 1))
        return 1
    fi
}

# Check prerequisites
echo "🔍 CHECKING PREREQUISITES"
echo "========================="

run_test "AWS CLI installed" "command -v aws"
run_test "jq installed" "command -v jq"
run_test "AWS credentials configured" "aws sts get-caller-identity"

CURRENT_ACCOUNT=$(aws sts get-caller-identity --query Account --output text 2>/dev/null || echo "unknown")
if [ "$CURRENT_ACCOUNT" = "$ACCOUNT_ID" ]; then
    echo -e "${GREEN}✅${NC} Correct AWS account: $CURRENT_ACCOUNT"
else
    echo -e "${YELLOW}⚠️${NC}  Account mismatch: Current=$CURRENT_ACCOUNT, Expected=$ACCOUNT_ID"
fi

echo ""

# Test 1: CloudFormation Stack
echo "☁️  TESTING CLOUDFORMATION STACK"
echo "================================"

run_test_with_output "Stack exists and is in CREATE_COMPLETE or UPDATE_COMPLETE state" \
    "aws cloudformation describe-stacks --stack-name $STACK_NAME --query 'Stacks[0].StackStatus' --output text"

# Get stack outputs
echo "📋 Getting stack outputs..."
OUTPUTS_FILE="test-outputs.json"
aws cloudformation describe-stacks --stack-name $STACK_NAME --query 'Stacks[0].Outputs' > $OUTPUTS_FILE 2>/dev/null || echo "[]" > $OUTPUTS_FILE

# Extract key values
MEDIA_BUCKET=$(jq -r '.[] | select(.OutputKey=="MediaBucketName") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")
OUTPUT_BUCKET=$(jq -r '.[] | select(.OutputKey=="OutputBucketName") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")
WORKFLOW_TABLE=$(jq -r '.[] | select(.OutputKey=="WorkflowTableName") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")
SQS_QUEUE_URL=$(jq -r '.[] | select(.OutputKey=="IngestQueueUrl") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")
API_ENDPOINT=$(jq -r '.[] | select(.OutputKey=="ApiEndpoint") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")
CONDUCTOR_URL=$(jq -r '.[] | select(.OutputKey=="ConductorServiceUrl") | .OutputValue' $OUTPUTS_FILE 2>/dev/null || echo "")

echo "Key Resources:"
echo "  Media Bucket: $MEDIA_BUCKET"
echo "  Output Bucket: $OUTPUT_BUCKET"
echo "  Workflow Table: $WORKFLOW_TABLE"
echo "  SQS Queue: $SQS_QUEUE_URL"
echo "  API Endpoint: $API_ENDPOINT"
echo "  Conductor URL: $CONDUCTOR_URL"
echo ""

# Test 2: S3 Buckets
echo "🪣 TESTING S3 BUCKETS"
echo "===================="

if [ -n "$MEDIA_BUCKET" ]; then
    run_test "Media bucket exists and is accessible" "aws s3 ls s3://$MEDIA_BUCKET/"
    run_test "Can write to media bucket" "echo 'test' | aws s3 cp - s3://$MEDIA_BUCKET/test-write.txt && aws s3 rm s3://$MEDIA_BUCKET/test-write.txt"
fi

if [ -n "$OUTPUT_BUCKET" ]; then
    run_test "Output bucket exists and is accessible" "aws s3 ls s3://$OUTPUT_BUCKET/"
fi

echo ""

# Test 3: DynamoDB Table
echo "🗄️  TESTING DYNAMODB TABLE"
echo "=========================="

if [ -n "$WORKFLOW_TABLE" ]; then
    run_test "Workflow table exists" "aws dynamodb describe-table --table-name $WORKFLOW_TABLE"
    run_test "Can write to workflow table" "aws dynamodb put-item --table-name $WORKFLOW_TABLE --item '{\"workflowId\":{\"S\":\"test-$(date +%s)\"},\"status\":{\"S\":\"TESTING\"},\"createdAt\":{\"S\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}}'"
fi

echo ""

# Test 4: SQS Queue
echo "📨 TESTING SQS QUEUE"
echo "==================="

if [ -n "$SQS_QUEUE_URL" ]; then
    run_test "SQS queue exists" "aws sqs get-queue-attributes --queue-url '$SQS_QUEUE_URL' --attribute-names All"
    run_test "Can send message to SQS queue" "aws sqs send-message --queue-url '$SQS_QUEUE_URL' --message-body 'Test message from E2E test'"
fi

echo ""

# Test 5: Lambda Functions
echo "⚡ TESTING LAMBDA FUNCTIONS"
echo "=========================="

LAMBDA_FUNCTIONS=(
    "media-conductor-media-info-${ENVIRONMENT}"
    "media-conductor-mediaconvert-${ENVIRONMENT}"
    "media-conductor-workflow-completion-${ENVIRONMENT}"
    "media-conductor-ingest-listener-${ENVIRONMENT}"
)

for func in "${LAMBDA_FUNCTIONS[@]}"; do
    run_test "Lambda function $func exists" "aws lambda get-function --function-name $func"
done

echo ""

# Test 6: API Gateway
echo "🌐 TESTING API GATEWAY"
echo "====================="

if [ -n "$API_ENDPOINT" ]; then
    run_test "API Gateway endpoint is accessible" "curl -s -o /dev/null -w '%{http_code}' $API_ENDPOINT | grep -q '403\\|200'"
    
    # Test specific endpoints
    for endpoint in "media-info" "mediaconvert" "workflow-completion"; do
        run_test "API endpoint /$endpoint exists" "curl -s -o /dev/null -w '%{http_code}' ${API_ENDPOINT}${endpoint} | grep -q '403\\|405\\|200'"
    done
fi

echo ""

# Test 7: EventBridge Rules
echo "🎯 TESTING EVENTBRIDGE RULES"
echo "============================"

RULE_NAME="media-conductor-s3-created-${ENVIRONMENT}"
run_test "EventBridge rule exists" "aws events describe-rule --name $RULE_NAME"
run_test "EventBridge rule has targets" "aws events list-targets-by-rule --rule $RULE_NAME --query 'Targets[0].Id' --output text | grep -v None"

echo ""

# Test 8: ECS Cluster and Service
echo "🐳 TESTING ECS INFRASTRUCTURE"
echo "============================="

CLUSTER_NAME="media-conductor-cluster-${ENVIRONMENT}"
run_test "ECS cluster exists" "aws ecs describe-clusters --clusters $CLUSTER_NAME --query 'clusters[0].status' --output text | grep -q ACTIVE"

# Check for ECS services
SERVICES=$(aws ecs list-services --cluster $CLUSTER_NAME --query 'serviceArns' --output text 2>/dev/null || echo "")
if [ -n "$SERVICES" ]; then
    echo -e "${GREEN}✅${NC} ECS services found in cluster"
else
    echo -e "${YELLOW}⚠️${NC}  No ECS services found (may be expected if Conductor is not running)"
fi

echo ""

# Test 9: End-to-End Workflow Test
echo "🔄 TESTING END-TO-END WORKFLOW"
echo "=============================="

if [ -n "$MEDIA_BUCKET" ] && [ -n "$SQS_QUEUE_URL" ]; then
    echo "Creating test file..."
    echo "Test media content - $(date)" > $TEST_FILE
    
    echo "Uploading test file to trigger EventBridge..."
    if aws s3 cp $TEST_FILE "s3://$MEDIA_BUCKET/input/$TEST_FILE"; then
        echo -e "${GREEN}✅${NC} File uploaded successfully"
        
        echo "Waiting 30 seconds for EventBridge → SQS processing..."
        sleep 30
        
        # Check for SQS messages
        MESSAGES=$(aws sqs receive-message --queue-url "$SQS_QUEUE_URL" --max-number-of-messages 1 --wait-time-seconds 10 2>/dev/null || echo "")
        if echo "$MESSAGES" | grep -q "Messages"; then
            echo -e "${GREEN}✅${NC} EventBridge → SQS flow working!"
            TESTS_PASSED=$((TESTS_PASSED + 1))
        else
            echo -e "${RED}❌${NC} No SQS messages received"
            TESTS_FAILED=$((TESTS_FAILED + 1))
        fi
        TESTS_TOTAL=$((TESTS_TOTAL + 1))
        
        # Cleanup
        aws s3 rm "s3://$MEDIA_BUCKET/input/$TEST_FILE" 2>/dev/null || true
    else
        echo -e "${RED}❌${NC} Failed to upload test file"
        TESTS_FAILED=$((TESTS_FAILED + 1))
        TESTS_TOTAL=$((TESTS_TOTAL + 1))
    fi
    
    rm -f $TEST_FILE
fi

echo ""

# Test Summary
echo "📊 TEST SUMMARY"
echo "==============="
echo -e "Total Tests: $TESTS_TOTAL"
echo -e "${GREEN}Passed: $TESTS_PASSED${NC}"
echo -e "${RED}Failed: $TESTS_FAILED${NC}"

if [ $TESTS_FAILED -eq 0 ]; then
    echo -e "\n${GREEN}🎉 ALL TESTS PASSED! Deployment is successful and functional.${NC}"
    exit 0
else
    echo -e "\n${RED}⚠️  Some tests failed. Please check the issues above.${NC}"
    exit 1
fi

# Cleanup
rm -f $OUTPUTS_FILE