/**
 * MediaConvert Job Settings Builder
 * Simplified and configurable job settings creation
 */

import { MediaInfo, MediaFile } from '../types/workflow';

interface JobConfig {
  inputUri: string;
  outputUri: string;
  mediaType: 'video' | 'audio';
}

const VIDEO_SETTINGS = {
  width: 854,
  height: 480,
  codec: 'H_264',
  maxBitrate: 1500000,
  rateControlMode: 'QVBR',
  qvbrQualityLevel: 7
};

const AUDIO_SETTINGS = {
  codec: 'AAC',
  bitrate: 128000,
  codingMode: 'CODING_MODE_2_0',
  sampleRate: 48000
};

export const createJobSettings = (
  mediaFile: MediaFile,
  mediaInfo: MediaInfo,
  outputBucket: string,
  outputPrefix: string
): any => {
  const inputUri = `s3://${mediaFile.bucket}/${mediaFile.key}`;
  const outputUri = `s3://${outputBucket}/${outputPrefix}`;
  
  return {
    Inputs: [{
      FileInput: inputUri,
      AudioSelectors: {
        'Audio Selector 1': {
          DefaultSelection: 'DEFAULT'
        }
      }
    }],
    OutputGroups: [{
      Name: 'File Group',
      OutputGroupSettings: {
        Type: 'FILE_GROUP_SETTINGS',
        FileGroupSettings: {
          Destination: outputUri
        }
      },
      Outputs: [{
        NameModifier: '_transcoded',
        ContainerSettings: {
          Container: 'MP4'
        },
        AudioDescriptions: [{
          CodecSettings: {
            Codec: 'AAC',
            AacSettings: {
              Bitrate: 128000,
              CodingMode: 'CODING_MODE_2_0',
              SampleRate: 48000
            }
          }
        }]
      }]
    }]
  };
};

const createInput = (config: JobConfig) => ({
  fileInput: config.inputUri,
  audioSelectors: { 'Audio Selector 1': { defaultSelection: 'DEFAULT' } },
  ...(config.mediaType === 'video' && {
    videoSelector: { colorSpace: 'FOLLOW' }
  })
});

const createOutputGroup = (config: JobConfig) => ({
  name: 'File Group',
  outputGroupSettings: {
    type: 'FILE_GROUP_SETTINGS',
    fileGroupSettings: {
      destination: config.outputUri
    }
  },
  outputs: [createOutput(config)]
});

const createOutput = (config: JobConfig) => {
  const output: any = {
    nameModifier: '_transcoded',
    containerSettings: {
      container: 'MP4'
    },
    audioDescriptions: [{
      audioTypeControl: 'FOLLOW_INPUT',
      codecSettings: {
        codec: 'AAC',
        aacSettings: {
          bitrate: 128000,
          codingMode: 'CODING_MODE_2_0',
          sampleRate: 48000
        }
      }
    }]
  };

  if (config.mediaType === 'video') {
    output.videoDescription = {
      width: 854,
      height: 480,
      codecSettings: {
        codec: 'H_264',
        h264Settings: {
          maxBitrate: 1500000,
          rateControlMode: 'QVBR',
          qvbrSettings: {
            qvbrQualityLevel: 7
          }
        }
      }
    };
  }

  return output;
};