# Sample Media Files

This directory contains sample media files for testing the workflow.

## Testing the Workflow

1. Deploy the stack:
   ```bash
   npm run deploy
   ```

2. Upload a sample file to the input bucket:
   ```bash
   # Get the input bucket name from the stack outputs
   INPUT_BUCKET=$(aws cloudformation describe-stacks --stack-name MediaProcessingStack --query 'Stacks[0].Outputs[?OutputKey==`InputBucketName`].OutputValue' --output text)
   
   # Upload a test file (you can use any video/audio file)
   aws s3 cp your-test-video.mp4 s3://$INPUT_BUCKET/
   ```

3. Monitor the workflow:
   ```bash
   # Check Step Function executions
   STATE_MACHINE_ARN=$(aws cloudformation describe-stacks --stack-name MediaProcessingStack --query 'Stacks[0].Outputs[?OutputKey==`StateMachineArn`].OutputValue' --output text)
   aws stepfunctions list-executions --state-machine-arn $STATE_MACHINE_ARN
   
   # Check DynamoDB for workflow status
   aws dynamodb scan --table-name media-workflow-tracking
   
   # Check output bucket for processed files
   OUTPUT_BUCKET=$(aws cloudformation describe-stacks --stack-name MediaProcessingStack --query 'Stacks[0].Outputs[?OutputKey==`OutputBucketName`].OutputValue' --output text)
   aws s3 ls s3://$OUTPUT_BUCKET/ --recursive
   ```

## Supported File Types

### Video Files
- MP4 (.mp4)
- AVI (.avi)
- MOV (.mov)
- MKV (.mkv)
- WMV (.wmv)
- FLV (.flv)
- WebM (.webm)

### Audio Files
- MP3 (.mp3)
- WAV (.wav)
- FLAC (.flac)
- AAC (.aac)
- M4A (.m4a)
- OGG (.ogg)

## Expected Output

For video files, the workflow will create:
- 720p H.264 encoded version
- AAC audio track
- MP4 container format

For audio files, the workflow will create:
- AAC encoded version
- 128 kbps bitrate
- 48 kHz sample rate
