/**
 * Unit Tests for Media Info Extractor
 */

import { MediaInfoExtractor } from '../../src/utils/media-info';
import { MediaFile } from '../../src/types/workflow';

describe('MediaInfoExtractor', () => {
  const mockVideoFile: MediaFile = {
    bucket: 'test-bucket',
    key: 'video/sample.mp4',
    size: 1024000,
    contentType: 'video/mp4',
    etag: 'abc123',
    lastModified: new Date()
  };

  const mockAudioFile: MediaFile = {
    bucket: 'test-bucket',
    key: 'audio/sample.mp3',
    size: 512000,
    contentType: 'audio/mpeg',
    etag: 'def456',
    lastModified: new Date()
  };

  const mockUnsupportedFile: MediaFile = {
    bucket: 'test-bucket',
    key: 'document/sample.pdf',
    size: 256000,
    contentType: 'application/pdf',
    etag: 'ghi789',
    lastModified: new Date()
  };

  describe('extractMediaInfo', () => {
    it('should extract video media info', async () => {
      const result = await MediaInfoExtractor.extractMediaInfo(mockVideoFile);
      
      expect(result.type).toBe('video');
      expect(result.duration).toBeDefined();
      expect(result.width).toBeDefined();
      expect(result.height).toBeDefined();
      expect(result.codec).toBeDefined();
    });

    it('should extract audio media info', async () => {
      const result = await MediaInfoExtractor.extractMediaInfo(mockAudioFile);
      
      expect(result.type).toBe('audio');
      expect(result.duration).toBeDefined();
      expect(result.audioChannels).toBeDefined();
      expect(result.audioSampleRate).toBeDefined();
    });

    it('should handle unsupported files', async () => {
      const result = await MediaInfoExtractor.extractMediaInfo(mockUnsupportedFile);
      
      expect(result.type).toBe('unknown');
    });
  });

  describe('isSupportedMediaFile', () => {
    it('should return true for video files', () => {
      const result = MediaInfoExtractor.isSupportedMediaFile(mockVideoFile);
      expect(result).toBe(true);
    });

    it('should return true for audio files', () => {
      const result = MediaInfoExtractor.isSupportedMediaFile(mockAudioFile);
      expect(result).toBe(true);
    });

    it('should return false for unsupported files', () => {
      const result = MediaInfoExtractor.isSupportedMediaFile(mockUnsupportedFile);
      expect(result).toBe(false);
    });
  });

  describe('getRecommendedPreset', () => {
    it('should return HD preset for high resolution video', () => {
      const mediaInfo = {
        type: 'video' as const,
        width: 1920,
        height: 1080
      };
      
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('1920x1080');
    });

    it('should return audio preset for audio files', () => {
      const mediaInfo = {
        type: 'audio' as const,
        audioChannels: 2
      };
      
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('Audio');
    });

    it('should throw error for unsupported media type', () => {
      const mediaInfo = {
        type: 'unknown' as const
      };
      
      expect(() => MediaInfoExtractor.getRecommendedPreset(mediaInfo)).toThrow();
    });
  });
});