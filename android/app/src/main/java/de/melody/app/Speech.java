package de.melody.app;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.List;
import java.util.Locale;

/** Listening and speaking for the driving mode. The web view itself can do neither. */
final class Speech {
    interface Heard { void result(String text, String error); }
    interface Spoken { void done(String id); }
    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer ear;
    private TextToSpeech voice;
    private boolean ready;
    private Runnable first;

    Speech(Context c) { context = c.getApplicationContext(); }

    void listen(Heard h) {
        stopListening();
        if (!SpeechRecognizer.isRecognitionAvailable(context)) { h.result(null, "service-not-allowed"); return; }
        ear = SpeechRecognizer.createSpeechRecognizer(context);
        ear.setRecognitionListener(new RecognitionListener() {
            private boolean over;
            private void end(String text, String error) { if (over) return; over = true; h.result(text, error); }
            @Override public void onResults(Bundle b) {
                List<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (l == null || l.isEmpty()) end(null, "no-speech"); else end(l.get(0), null);
            }
            @Override public void onError(int code) {
                end(null, code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ? "not-allowed" : code == SpeechRecognizer.ERROR_NETWORK || code == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "network" : "no-speech");
            }
            @Override public void onReadyForSpeech(Bundle b) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float v) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onPartialResults(Bundle b) {}
            @Override public void onEvent(int t, Bundle b) {}
        });
        ear.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE"));
    }
    void stopListening() { if (ear != null) { ear.destroy(); ear = null; } }

    void speak(String id, String text, float rate, Spoken spoken) {
        Runnable say = () -> {
            voice.setSpeechRate(rate > 0.3f && rate < 3 ? rate : 1);
            if (voice.speak(text, TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) spoken.done(id);
        };
        if (ready) { say.run(); return; }
        first = say;
        if (voice != null) return;
        voice = new TextToSpeech(context, status -> main.post(() -> {
            if (voice == null) return;
            if (status != TextToSpeech.SUCCESS) { voice.shutdown(); voice = null; first = null; spoken.done(id); return; }
            voice.setLanguage(Locale.GERMANY);
            voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) {}
                @Override public void onDone(String u) { main.post(() -> spoken.done(u)); }
                @Override public void onStop(String u, boolean interrupted) { onDone(u); }
                @SuppressWarnings("deprecation") @Override public void onError(String u) { onDone(u); }
            });
            ready = true;
            if (first != null) first.run();
            first = null;
        }));
    }
    void hush() { first = null; if (ready) voice.stop(); }
    void close() {
        stopListening();
        if (voice != null) { voice.shutdown(); voice = null; }
        ready = false;
    }
}
