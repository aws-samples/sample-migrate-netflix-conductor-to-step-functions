/**
 * Media Information Utility
 * Extracts media metadata using AWS MediaConvert or external tools
 */

import {MediaFile, MediaInfo} from '../types/workflow';

export class MediaInfoExtractor {
  /**
   * Extract media information from file
   * In production, this would use mediainfo CLI tool or AWS MediaConvert
   */
  static async extractMediaInfo(mediaFile: MediaFile): Promise<MediaInfo> {
    try {
      // Determine media type based on file extension and content type
      const mediaType = this.determineMediaType(mediaFile);
      
      // In a real implementation, you would:
      // 1. Download a small portion of the file
      // 2. Use mediainfo CLI tool or ffprobe
      // 3. Parse the output to extract metadata
      
      // Mock implementation for demonstration
      const mediaInfo: MediaInfo = { type: mediaType };
      
      if (mediaType === 'video') {
        mediaInfo.duration = 120;
        mediaInfo.width = 1920;
        mediaInfo.height = 1080;
        mediaInfo.bitrate = 5000000;
        mediaInfo.codec = 'h264';
        mediaInfo.frameRate = 29.97;
        mediaInfo.audioChannels = 2;
        mediaInfo.audioSampleRate = 48000;
      } else if (mediaType === 'audio') {
        mediaInfo.duration = 180;
        mediaInfo.bitrate = 320000;
        mediaInfo.codec = 'aac';
        mediaInfo.audioChannels = 2;
        mediaInfo.audioSampleRate = 48000;
      }
      
      return mediaInfo;
    } catch (error) {
      console.error('Error extracting media info:', error);
      return { type: 'unknown' };
    }
  }

  private static readonly VIDEO_EXTENSIONS = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'm4v', 'wmv'];
  private static readonly VIDEO_CONTENT_TYPES = ['video/'];
  private static readonly AUDIO_EXTENSIONS = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'wma'];
  private static readonly AUDIO_CONTENT_TYPES = ['audio/'];

  /**
   * Determine media type from file metadata
   */
  private static determineMediaType(mediaFile: MediaFile): 'audio' | 'video' | 'unknown' {
    const extension = mediaFile.key.toLowerCase().split('.').pop() || '';
    const contentType = (mediaFile.contentType || '').toLowerCase();

    if (MediaInfoExtractor.VIDEO_EXTENSIONS.includes(extension) || 
        MediaInfoExtractor.VIDEO_CONTENT_TYPES.some(type => contentType.includes(type))) {
      return 'video';
    }

    if (MediaInfoExtractor.AUDIO_EXTENSIONS.includes(extension) || 
        MediaInfoExtractor.AUDIO_CONTENT_TYPES.some(type => contentType.includes(type))) {
      return 'audio';
    }

    return 'unknown';
  }

  /**
   * Validate if file is supported for processing
   */
  static isSupportedMediaFile(mediaFile: MediaFile): boolean {
    const mediaType = this.determineMediaType(mediaFile);
    return mediaType !== 'unknown';
  }

  /**
   * Get recommended MediaConvert preset based on media info
   */
  static getRecommendedPreset(mediaInfo: MediaInfo): string | null {
    if (mediaInfo.type === 'unknown') {
      throw new Error(`Unsupported media type: ${mediaInfo.type}`);
    }
    
    if (mediaInfo.type === 'video') {
      // Return appropriate video preset based on resolution and quality
      if (mediaInfo.width && mediaInfo.width >= 1920) {
        return 'System-Generic_Hd_Mp4_Av1_Aac_16x9_1920x1080p_24Hz_6Mbps';
      } else if (mediaInfo.width && mediaInfo.width >= 1280) {
        return 'System-Generic_Hd_Mp4_Av1_Aac_16x9_1280x720p_24Hz_3.5Mbps';
      } else {
        return 'System-Generic_Sd_Mp4_Av1_Aac_4x3_640x480p_24Hz_1.5Mbps';
      }
    } else if (mediaInfo.type === 'audio') {
      return 'System-Generic_Audio_Aac_128k';
    }

    return null;
  }
}