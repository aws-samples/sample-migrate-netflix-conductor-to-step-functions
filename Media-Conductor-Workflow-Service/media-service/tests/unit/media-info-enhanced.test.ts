/**
 * Enhanced Unit Tests for Media Info Extractor
 */

import { MediaInfoExtractor } from '../../src/utils/media-info';
import { MediaFile } from '../../src/types/workflow';

describe('MediaInfoExtractor Enhanced', () => {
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

  describe('Media Type Detection by Extension', () => {
    const videoFormats = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'm4v', 'wmv'];
    const audioFormats = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'wma'];

    videoFormats.forEach(format => {
      it(`should detect ${format} as video format`, async () => {
        const file: MediaFile = {
          ...mockVideoFile,
          key: `video/test.${format}`,
          contentType: ''
        };
        const result = await MediaInfoExtractor.extractMediaInfo(file);
        expect(result.type).toBe('video');
        expect(MediaInfoExtractor.isSupportedMediaFile(file)).toBe(true);
      });
    });

    audioFormats.forEach(format => {
      it(`should detect ${format} as audio format`, async () => {
        const file: MediaFile = {
          ...mockAudioFile,
          key: `audio/test.${format}`,
          contentType: ''
        };
        const result = await MediaInfoExtractor.extractMediaInfo(file);
        expect(result.type).toBe('audio');
        expect(MediaInfoExtractor.isSupportedMediaFile(file)).toBe(true);
      });
    });
  });

  describe('Media Type Detection by Content Type', () => {
    it('should detect video by content type when extension is unknown', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        key: 'unknown.xyz',
        contentType: 'video/quicktime'
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('video');
    });

    it('should detect audio by content type when extension is unknown', async () => {
      const file: MediaFile = {
        ...mockAudioFile,
        key: 'unknown.xyz',
        contentType: 'audio/wav'
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('audio');
    });
  });

  describe('Preset Recommendations', () => {
    it('should return HD preset for 1920x1080 video', () => {
      const mediaInfo = { type: 'video' as const, width: 1920, height: 1080 };
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('1920x1080');
    });

    it('should return 720p preset for 1280x720 video', () => {
      const mediaInfo = { type: 'video' as const, width: 1280, height: 720 };
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('1280x720');
    });

    it('should return SD preset for lower resolution video', () => {
      const mediaInfo = { type: 'video' as const, width: 640, height: 480 };
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('640x480');
    });

    it('should return audio preset for audio files', () => {
      const mediaInfo = { type: 'audio' as const };
      const preset = MediaInfoExtractor.getRecommendedPreset(mediaInfo);
      expect(preset).toContain('Audio');
    });

    it('should throw error for unknown media type', () => {
      const mediaInfo = { type: 'unknown' as const };
      expect(() => MediaInfoExtractor.getRecommendedPreset(mediaInfo))
        .toThrow('Unsupported media type: unknown');
    });
  });

  describe('Edge Cases', () => {
    it('should handle uppercase extensions', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        key: 'video/SAMPLE.MP4'
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('video');
    });

    it('should handle mixed case content types', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        key: 'unknown.xyz',
        contentType: 'VIDEO/MP4'
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('video');
    });

    it('should handle files with multiple dots', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        key: 'video/sample.backup.final.mp4'
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('video');
    });

    it('should handle files with no extension', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        key: 'noextension',
        contentType: ''
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('unknown');
    });

    it('should handle undefined content type', async () => {
      const file: MediaFile = {
        ...mockVideoFile,
        contentType: undefined as any
      };
      const result = await MediaInfoExtractor.extractMediaInfo(file);
      expect(result.type).toBe('video');
    });
  });

  describe('Error Handling', () => {
    it('should return unknown type on extraction errors', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      
      // Force error by mocking private method
      const originalMethod = (MediaInfoExtractor as any).determineMediaType;
      (MediaInfoExtractor as any).determineMediaType = jest.fn(() => {
        throw new Error('Forced error');
      });

      const result = await MediaInfoExtractor.extractMediaInfo(mockVideoFile);
      expect(result.type).toBe('unknown');
      
      (MediaInfoExtractor as any).determineMediaType = originalMethod;
      consoleSpy.mockRestore();
    });
  });
});