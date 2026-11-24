// Remove the application's provenance footer from cumulative answer text.
export const answerSpeechText=text=>String(text).replace(/\n{2,}(?:依据来源|知识来源|图像观察来自|数据依据)[\s\S]*$/u,'').trimEnd();
