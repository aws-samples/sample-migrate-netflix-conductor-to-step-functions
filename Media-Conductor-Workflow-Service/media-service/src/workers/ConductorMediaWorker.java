package com.aws.media.conductor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;
import software.amazon.awssdk.services.mediaconvert.MediaConvertClient;
import software.amazon.awssdk.services.mediaconvert.model.*;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

public class ConductorMediaWorker {
    
    private static final String CONDUCTOR_URL = "http://localhost:8080/api";
    private static final int POLL_INTERVAL = 1000;
    private static final int MAX_CONSECUTIVE_ERRORS = 5;
    private static final String MEDIACONVERT_ROLE = "arn:aws:iam::175602434813:role/MediaConvertServiceRole";
    private static final String DYNAMODB_TABLE = "simple-media-workflows-dev";
    
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final MediaConvertClient mediaConvertClient;
    private final DynamoDbClient dynamoDbClient;
    private final S3Client s3Client;
    
    public ConductorMediaWorker() {
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
        this.objectMapper = new ObjectMapper();
        
        // Initialize AWS clients
        this.mediaConvertClient = MediaConvertClient.builder()
            .region(Region.US_EAST_1)
            .credentialsProvider(DefaultCredentialsProvider.create())
            .build();
            
        this.dynamoDbClient = DynamoDbClient.builder()
            .region(Region.US_EAST_1)
            .credentialsProvider(DefaultCredentialsProvider.create())
            .build();
            
        this.s3Client = S3Client.builder()
            .region(Region.US_EAST_1)
            .credentialsProvider(DefaultCredentialsProvider.create())
            .build();
    }
    
    public static void main(String[] args) {
        ConductorMediaWorker worker = new ConductorMediaWorker();
        
        // Start task workers
        CompletableFuture.allOf(
            CompletableFuture.runAsync(() -> worker.pollAndExecuteTask("media_info_task", worker::mediaInfoHandler)),
            CompletableFuture.runAsync(() -> worker.pollAndExecuteTask("video_proxy_task", worker::videoProxyHandler)),
            CompletableFuture.runAsync(() -> worker.pollAndExecuteTask("audio_proxy_task", worker::audioProxyHandler))
        ).join();
    }
    
    private void pollAndExecuteTask(String taskType, TaskHandler handler) {
        System.out.println("🔄 Starting worker for " + taskType);
        int consecutiveErrors = 0;
        
        while (true) {
            try {
                HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(CONDUCTOR_URL + "/tasks/poll/" + taskType))
                    .timeout(Duration.ofSeconds(5))
                    .GET()
                    .build();
                
                HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
                
                if (response.statusCode() == 200 && !response.body().isEmpty()) {
                    JsonNode task = objectMapper.readTree(response.body());
                    
                    if (task.has("taskId")) {
                        String taskId = task.get("taskId").asText();
                        System.out.println("🎯 Processing " + taskType + ": " + taskId);
                        
                        long startTime = System.currentTimeMillis();
                        TaskResult result = handler.handle(task);
                        long duration = System.currentTimeMillis() - startTime;
                        
                        System.out.println("⏱️  Task " + taskId + " took " + duration + "ms");
                        
                        // Update task status
                        updateTaskStatus(task, result);
                        
                        System.out.println("✅ Completed " + taskType + ": " + taskId + " (" + result.status + ")");
                        consecutiveErrors = 0;
                    }
                } else {
                    System.out.print(".");
                }
                
            } catch (Exception error) {
                consecutiveErrors++;
                System.err.println("❌ Error in " + taskType + " (" + consecutiveErrors + "/" + MAX_CONSECUTIVE_ERRORS + "): " + error.getMessage());
                
                if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                    System.err.println("💥 Too many consecutive errors in " + taskType + ". Stopping worker.");
                    System.exit(1);
                }
            }
            
            try {
                Thread.sleep(POLL_INTERVAL);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }
    
    private void updateTaskStatus(JsonNode task, TaskResult result) throws IOException, InterruptedException {
        ObjectNode updateRequest = objectMapper.createObjectNode();
        updateRequest.put("taskId", task.get("taskId").asText());
        updateRequest.put("workflowInstanceId", task.get("workflowInstanceId").asText());
        updateRequest.put("status", result.status);
        updateRequest.set("outputData", result.outputData);
        
        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create(CONDUCTOR_URL + "/tasks"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(updateRequest.toString()))
            .build();
            
        httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }
    
    private TaskResult mediaInfoHandler(JsonNode task) {
        try {
            JsonNode inputData = task.get("inputData");
            String mediaFile = inputData.get("mediaFile").asText();
            String fileExtension = mediaFile.substring(mediaFile.lastIndexOf('.') + 1).toLowerCase();
            
            Set<String> videoExtensions = Set.of("mp4", "avi", "mov", "mkv", "wmv", "flv", "webm");
            Set<String> audioExtensions = Set.of("mp3", "wav", "aac", "flac", "ogg", "m4a");
            
            String mediaType = "unknown";
            if (videoExtensions.contains(fileExtension)) {
                mediaType = "video";
            } else if (audioExtensions.contains(fileExtension)) {
                mediaType = "audio";
            }
            
            ObjectNode mediaInfo = objectMapper.createObjectNode();
            mediaInfo.put("type", mediaType);
            mediaInfo.put("duration", mediaType.equals("video") ? 120 : 180);
            mediaInfo.put("format", fileExtension);
            
            ObjectNode outputData = objectMapper.createObjectNode();
            outputData.set("mediaInfo", mediaInfo);
            
            return new TaskResult("COMPLETED", outputData);
            
        } catch (Exception e) {
            ObjectNode errorData = objectMapper.createObjectNode();
            errorData.put("error", e.getMessage());
            return new TaskResult("FAILED", errorData);
        }
    }
    
    private TaskResult videoProxyHandler(JsonNode task) {
        try {
            System.out.println("🎬 Starting video proxy handler");
            
            JsonNode inputData = task.get("inputData");
            String workflowId = inputData.get("workflowId").asText();
            String mediaFile = inputData.get("mediaFile").asText();
            String outputBucket = inputData.get("outputBucket").asText();
            
            // Get MediaConvert endpoint
            DescribeEndpointsResponse endpointResponse = mediaConvertClient.describeEndpoints(
                DescribeEndpointsRequest.builder().build()
            );
            String endpoint = endpointResponse.endpoints().get(0).url();
            
            MediaConvertClient mcClient = MediaConvertClient.builder()
                .region(Region.US_EAST_1)
                .endpointOverride(URI.create(endpoint))
                .credentialsProvider(DefaultCredentialsProvider.create())
                .build();
            
            // Verify input file exists
            String[] s3Parts = mediaFile.replace("s3://", "").split("/", 2);
            String inputBucket = s3Parts[0];
            String inputKey = s3Parts[1];
            
            s3Client.headObject(HeadObjectRequest.builder()
                .bucket(inputBucket)
                .key(inputKey)
                .build());
            
            String fileName = inputKey.substring(inputKey.lastIndexOf('/') + 1, inputKey.lastIndexOf('.'));
            
            // Create MediaConvert job
            JobSettings jobSettings = createVideoJobSettings(mediaFile, outputBucket);
            
            // Add delay to avoid rate limiting
            Thread.sleep(2000);
            
            CreateJobResponse jobResponse = mcClient.createJob(CreateJobRequest.builder()
                .role(MEDIACONVERT_ROLE)
                .settings(jobSettings)
                .userMetadata(Map.of("workflowId", workflowId, "mediaType", "video"))
                .build());
            
            System.out.println("✅ MediaConvert job created: " + jobResponse.job().id());
            
            // Update DynamoDB
            updateDynamoDB(workflowId, jobResponse.job().id());
            
            ObjectNode outputData = objectMapper.createObjectNode();
            outputData.put("jobId", jobResponse.job().id());
            outputData.put("proxyLocation", "s3://" + outputBucket + "/proxies/" + fileName + "_proxy.mp4");
            outputData.put("message", "MediaConvert job created for video proxy");
            
            return new TaskResult("COMPLETED", outputData);
            
        } catch (Exception e) {
            System.err.println("💥 Video proxy error: " + e.getMessage());
            
            ObjectNode errorData = objectMapper.createObjectNode();
            errorData.put("error", e.getMessage());
            errorData.put("errorType", e.getClass().getSimpleName());
            
            return new TaskResult("FAILED", errorData);
        }
    }
    
    private TaskResult audioProxyHandler(JsonNode task) {
        try {
            System.out.println("🎵 Starting audio proxy handler");
            
            JsonNode inputData = task.get("inputData");
            String workflowId = inputData.get("workflowId").asText();
            String mediaFile = inputData.get("mediaFile").asText();
            String outputBucket = inputData.get("outputBucket").asText();
            
            // Get MediaConvert endpoint
            DescribeEndpointsResponse endpointResponse = mediaConvertClient.describeEndpoints(
                DescribeEndpointsRequest.builder().build()
            );
            String endpoint = endpointResponse.endpoints().get(0).url();
            
            MediaConvertClient mcClient = MediaConvertClient.builder()
                .region(Region.US_EAST_1)
                .endpointOverride(URI.create(endpoint))
                .credentialsProvider(DefaultCredentialsProvider.create())
                .build();
            
            // Verify input file exists
            String[] s3Parts = mediaFile.replace("s3://", "").split("/", 2);
            String inputBucket = s3Parts[0];
            String inputKey = s3Parts[1];
            
            s3Client.headObject(HeadObjectRequest.builder()
                .bucket(inputBucket)
                .key(inputKey)
                .build());
            
            String fileName = inputKey.substring(inputKey.lastIndexOf('/') + 1, inputKey.lastIndexOf('.'));
            
            // Create MediaConvert job
            JobSettings jobSettings = createAudioJobSettings(mediaFile, outputBucket);
            
            // Add delay to avoid rate limiting
            Thread.sleep(3000);
            
            CreateJobResponse jobResponse = mcClient.createJob(CreateJobRequest.builder()
                .role(MEDIACONVERT_ROLE)
                .settings(jobSettings)
                .userMetadata(Map.of("workflowId", workflowId, "mediaType", "audio"))
                .build());
            
            System.out.println("✅ Audio MediaConvert job created: " + jobResponse.job().id());
            
            // Update DynamoDB
            updateDynamoDB(workflowId, jobResponse.job().id());
            
            ObjectNode outputData = objectMapper.createObjectNode();
            outputData.put("jobId", jobResponse.job().id());
            outputData.put("proxyLocation", "s3://" + outputBucket + "/proxies/" + fileName + "_proxy.mp4");
            outputData.put("message", "MediaConvert job created for audio proxy");
            
            return new TaskResult("COMPLETED", outputData);
            
        } catch (Exception e) {
            System.err.println("💥 Audio proxy error: " + e.getMessage());
            
            ObjectNode errorData = objectMapper.createObjectNode();
            errorData.put("error", e.getMessage());
            errorData.put("errorType", e.getClass().getSimpleName());
            
            return new TaskResult("FAILED", errorData);
        }
    }
    
    private JobSettings createVideoJobSettings(String inputFile, String outputBucket) {
        return JobSettings.builder()
            .timecodeConfig(TimecodeConfig.builder().source(TimecodeSource.ZEROBASED).build())
            .inputs(Input.builder()
                .fileInput(inputFile)
                .audioSelectors(Map.of("Audio Selector 1", 
                    AudioSelector.builder().defaultSelection(AudioDefaultSelection.DEFAULT).build()))
                .videoSelector(VideoSelector.builder().build())
                .timecodeSource(InputTimecodeSource.ZEROBASED)
                .build())
            .outputGroups(OutputGroup.builder()
                .name("File Group")
                .outputGroupSettings(OutputGroupSettings.builder()
                    .type(OutputGroupType.FILE_GROUP_SETTINGS)
                    .fileGroupSettings(FileGroupSettings.builder()
                        .destination("s3://" + outputBucket + "/proxies/")
                        .build())
                    .build())
                .outputs(Output.builder()
                    .nameModifier("_proxy")
                    .containerSettings(ContainerSettings.builder()
                        .container(ContainerType.MP4)
                        .mp4Settings(Mp4Settings.builder()
                            .cslgAtom(Mp4CslgAtom.INCLUDE)
                            .freeSpaceBox(Mp4FreeSpaceBox.EXCLUDE)
                            .moovPlacement(Mp4MoovPlacement.PROGRESSIVE_DOWNLOAD)
                            .build())
                        .build())
                    .videoDescription(VideoDescription.builder()
                        .width(854)
                        .height(480)
                        .scalingBehavior(ScalingBehavior.DEFAULT)
                        .codecSettings(VideoCodecSettings.builder()
                            .codec(VideoCodec.H_264)
                            .h264Settings(H264Settings.builder()
                                .interlaceMode(H264InterlaceMode.PROGRESSIVE)
                                .bitrate(1500000)
                                .rateControlMode(H264RateControlMode.CBR)
                                .codecProfile(H264CodecProfile.HIGH)
                                .gopSize(30.0)
                                .build())
                            .build())
                        .build())
                    .audioDescriptions(AudioDescription.builder()
                        .audioTypeControl(AudioTypeControl.FOLLOW_INPUT)
                        .audioSourceName("Audio Selector 1")
                        .codecSettings(AudioCodecSettings.builder()
                            .codec(AudioCodec.AAC)
                            .aacSettings(AacSettings.builder()
                                .bitrate(128000)
                                .rateControlMode(AacRateControlMode.CBR)
                                .codecProfile(AacCodecProfile.LC)
                                .codingMode(AacCodingMode.CODING_MODE_2_0)
                                .sampleRate(48000)
                                .build())
                            .build())
                        .build())
                    .build())
                .build())
            .build();
    }
    
    private JobSettings createAudioJobSettings(String inputFile, String outputBucket) {
        return JobSettings.builder()
            .timecodeConfig(TimecodeConfig.builder().source(TimecodeSource.ZEROBASED).build())
            .inputs(Input.builder()
                .fileInput(inputFile)
                .audioSelectors(Map.of("Audio Selector 1", 
                    AudioSelector.builder().defaultSelection(AudioDefaultSelection.DEFAULT).build()))
                .timecodeSource(InputTimecodeSource.ZEROBASED)
                .build())
            .outputGroups(OutputGroup.builder()
                .name("File Group")
                .outputGroupSettings(OutputGroupSettings.builder()
                    .type(OutputGroupType.FILE_GROUP_SETTINGS)
                    .fileGroupSettings(FileGroupSettings.builder()
                        .destination("s3://" + outputBucket + "/proxies/")
                        .build())
                    .build())
                .outputs(Output.builder()
                    .nameModifier("_proxy")
                    .containerSettings(ContainerSettings.builder()
                        .container(ContainerType.MP4)
                        .mp4Settings(Mp4Settings.builder()
                            .cslgAtom(Mp4CslgAtom.INCLUDE)
                            .freeSpaceBox(Mp4FreeSpaceBox.EXCLUDE)
                            .moovPlacement(Mp4MoovPlacement.PROGRESSIVE_DOWNLOAD)
                            .build())
                        .build())
                    .audioDescriptions(AudioDescription.builder()
                        .audioTypeControl(AudioTypeControl.FOLLOW_INPUT)
                        .audioSourceName("Audio Selector 1")
                        .codecSettings(AudioCodecSettings.builder()
                            .codec(AudioCodec.AAC)
                            .aacSettings(AacSettings.builder()
                                .bitrate(128000)
                                .rateControlMode(AacRateControlMode.CBR)
                                .codecProfile(AacCodecProfile.LC)
                                .codingMode(AacCodingMode.CODING_MODE_2_0)
                                .sampleRate(48000)
                                .build())
                            .build())
                        .build())
                    .build())
                .build())
            .build();
    }
    
    private void updateDynamoDB(String workflowId, String jobId) {
        Map<String, AttributeValue> key = Map.of("workflowId", AttributeValue.builder().s(workflowId).build());
        Map<String, AttributeValue> values = Map.of(
            ":jobId", AttributeValue.builder().s(jobId).build(),
            ":time", AttributeValue.builder().s(Instant.now().toString()).build()
        );
        
        dynamoDbClient.updateItem(UpdateItemRequest.builder()
            .tableName(DYNAMODB_TABLE)
            .key(key)
            .updateExpression("SET jobId = :jobId, updatedAt = :time")
            .expressionAttributeValues(values)
            .build());
    }
    
    @FunctionalInterface
    private interface TaskHandler {
        TaskResult handle(JsonNode task);
    }
    
    private static class TaskResult {
        final String status;
        final JsonNode outputData;
        
        TaskResult(String status, JsonNode outputData) {
            this.status = status;
            this.outputData = outputData;
        }
    }
}