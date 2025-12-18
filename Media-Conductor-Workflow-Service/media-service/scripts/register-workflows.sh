#!/bin/bash

# Register Workflows with Conductor
set -e

echo "📝 Registering workflows with Conductor..."

# Get Conductor service URL from stack outputs
CONDUCTOR_URL=$(aws cloudformation describe-stacks \
    --stack-name MediaConductorWorkflow-dev \
    --query 'Stacks[0].Outputs[?OutputKey==`ConductorServiceUrl`].OutputValue' \
    --output text 2>/dev/null)

if [ -z "$CONDUCTOR_URL" ]; then
    echo "❌ Could not retrieve Conductor service URL from stack outputs"
    echo "   Make sure the stack is deployed successfully"
    exit 1
fi

echo "🔗 Conductor URL: $CONDUCTOR_URL"

# Wait for Conductor to be ready
echo "⏳ Waiting for Conductor service to be ready..."
for i in {1..30}; do
    if curl -s -f "$CONDUCTOR_URL/health" > /dev/null 2>&1; then
        echo "✅ Conductor service is ready"
        break
    fi
    
    if [ $i -eq 30 ]; then
        echo "❌ Conductor service is not responding after 5 minutes"
        echo "   Check the ECS service logs for issues"
        exit 1
    fi
    
    echo "   Attempt $i/30 - waiting 10 seconds..."
    sleep 10
done

# Register task definitions
echo ""
echo "📋 Registering task definitions..."

# Media Info Task
cat > /tmp/media-info-task.json << 'EOF'
{
  "name": "media_info_task",
  "description": "Extract media information from uploaded files",
  "retryCount": 3,
  "timeoutSeconds": 300,
  "inputKeys": ["inputFileLocation", "workflowId"],
  "outputKeys": ["mediaInfo", "duration", "format", "resolution"]
}
EOF

# MediaConvert Task
cat > /tmp/mediaconvert-task.json << 'EOF'
{
  "name": "mediaconvert_task", 
  "description": "Convert media files using AWS MediaConvert",
  "retryCount": 3,
  "timeoutSeconds": 1800,
  "inputKeys": ["inputFileLocation", "outputLocation", "mediaConvertJobTemplate"],
  "outputKeys": ["jobId", "outputLocation", "status"]
}
EOF

# Workflow Completion Task
cat > /tmp/workflow-completion-task.json << 'EOF'
{
  "name": "workflow_completion_task",
  "description": "Handle workflow completion and notifications",
  "retryCount": 2,
  "timeoutSeconds": 60,
  "inputKeys": ["workflowId", "status", "outputLocation"],
  "outputKeys": ["notificationSent", "workflowStatus"]
}
EOF

# Register each task definition
for task_file in /tmp/media-info-task.json /tmp/mediaconvert-task.json /tmp/workflow-completion-task.json; do
    task_name=$(jq -r '.name' "$task_file")
    echo "   Registering task: $task_name"
    
    response=$(curl -s -X POST \
        -H "Content-Type: application/json" \
        -d @"$task_file" \
        "$CONDUCTOR_URL/api/metadata/taskdefs")
    
    if [ $? -eq 0 ]; then
        echo "   ✅ Successfully registered $task_name"
    else
        echo "   ❌ Failed to register $task_name"
    fi
done

# Register workflow definition
echo ""
echo "🔄 Registering workflow definition..."

cat > /tmp/media-processing-workflow.json << 'EOF'
{
  "name": "media_processing_workflow",
  "description": "Complete media processing pipeline",
  "version": 1,
  "tasks": [
    {
      "name": "extract_media_info",
      "taskReferenceName": "extract_media_info_ref",
      "inputParameters": {
        "inputFileLocation": "${workflow.input.inputFileLocation}",
        "workflowId": "${workflow.workflowId}"
      },
      "type": "SIMPLE"
    },
    {
      "name": "convert_media",
      "taskReferenceName": "convert_media_ref", 
      "inputParameters": {
        "inputFileLocation": "${workflow.input.inputFileLocation}",
        "outputLocation": "${workflow.input.outputLocation}",
        "mediaConvertJobTemplate": "${workflow.input.mediaConvertJobTemplate}"
      },
      "type": "SIMPLE"
    },
    {
      "name": "complete_workflow",
      "taskReferenceName": "complete_workflow_ref",
      "inputParameters": {
        "workflowId": "${workflow.workflowId}",
        "status": "COMPLETED",
        "outputLocation": "${convert_media_ref.output.outputLocation}"
      },
      "type": "SIMPLE"
    }
  ],
  "inputParameters": ["inputFileLocation", "outputLocation", "mediaConvertJobTemplate"],
  "outputParameters": {
    "finalOutputLocation": "${complete_workflow_ref.output.outputLocation}",
    "workflowStatus": "${complete_workflow_ref.output.workflowStatus}"
  },
  "schemaVersion": 2,
  "restartable": true,
  "workflowStatusListenerEnabled": true
}
EOF

response=$(curl -s -X POST \
    -H "Content-Type: application/json" \
    -d @/tmp/media-processing-workflow.json \
    "$CONDUCTOR_URL/api/metadata/workflow")

if [ $? -eq 0 ]; then
    echo "✅ Successfully registered media_processing_workflow"
else
    echo "❌ Failed to register media_processing_workflow"
fi

# Clean up temporary files
rm -f /tmp/media-info-task.json /tmp/mediaconvert-task.json /tmp/workflow-completion-task.json /tmp/media-processing-workflow.json

echo ""
echo "🎉 Workflow registration completed!"
echo ""
echo "📊 You can now:"
echo "   1. View registered workflows at: $CONDUCTOR_URL/ui"
echo "   2. Start workflows via API: $CONDUCTOR_URL/api/workflow"
echo "   3. Monitor executions in the Conductor UI"