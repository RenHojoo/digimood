package com.digimood.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Saves a backup through the system file picker, or hands it to the share sheet.
 *
 * Two steps: stage() receives the (possibly multi-megabyte) backup text and
 * writes it to a temp file; export()/share() then launch the system UI with only
 * a file name. This matters: while an activity-for-result call is pending,
 * Capacitor copies the call's data into the Activity's saved instance state when
 * the picker backgrounds the app, and a Bundle over ~1 MB kills the process
 * (TransactionTooLargeException). Keep large payloads out of those calls.
 */
@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    // Must match the <cache-path> in res/xml/file_paths.xml.
    private static final String TEMP_DIR = "digimood-export";

    // The staged file; kept across process death while the picker is open.
    private String stagedPath;

    @Override
    protected Bundle saveInstanceState() {
        Bundle state = new Bundle();
        if (stagedPath != null) state.putString("stagedPath", stagedPath);
        return state;
    }

    @Override
    protected void restoreState(Bundle state) {
        if (state != null) stagedPath = state.getString("stagedPath");
    }

    private void discardStaged() {
        if (stagedPath != null) {
            new File(stagedPath).delete();
            stagedPath = null;
        }
    }

    private File stagedFile() {
        if (stagedPath == null) return null;
        File file = new File(stagedPath);
        return file.exists() ? file : null;
    }

    /** Writes the content to a fresh temp file, removing any left over from earlier exports. */
    @PluginMethod
    public void stage(PluginCall call) {
        String content = call.getString("content");
        String filename = call.getString("filename", "export.json");
        if (content == null) {
            call.reject("No content provided");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), TEMP_DIR);
            File[] stale = dir.listFiles();
            if (stale != null) for (File f : stale) f.delete();
            dir.mkdirs();
            // Only the file name is used, so a crafted name cannot escape the temp dir.
            File file = new File(dir, new File(filename).getName());
            try (OutputStream os = new FileOutputStream(file)) {
                os.write(content.getBytes(StandardCharsets.UTF_8));
            }
            stagedPath = file.getAbsolutePath();
            call.resolve();
        } catch (Exception e) {
            stagedPath = null;
            call.reject("Failed to prepare file", e);
        }
    }

    @PluginMethod
    public void export(PluginCall call) {
        File file = stagedFile();
        if (file == null) {
            call.reject("Nothing staged");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, file.getName());
        startActivityForResult(call, intent, "onExportResult");
    }

    @ActivityCallback
    public void onExportResult(PluginCall call, ActivityResult result) {
        File file = stagedFile();
        if (file == null) {
            call.reject("Export session expired");
            return;
        }

        Uri destination = result.getResultCode() == Activity.RESULT_OK && result.getData() != null
            ? result.getData().getData()
            : null;
        if (destination == null) {
            discardStaged();
            call.reject("Export cancelled");
            return;
        }

        try (FileInputStream in = new FileInputStream(file);
             // "wt" truncates: with plain "w" some providers leave the tail of a
             // longer file when the user picks an existing backup to overwrite.
             OutputStream out = getContext().getContentResolver().openOutputStream(destination, "wt")) {
            if (out == null) {
                call.reject("Could not open destination file");
                return;
            }
            byte[] buffer = new byte[8192];
            int len;
            while ((len = in.read(buffer)) != -1) out.write(buffer, 0, len);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to write export file", e);
        } finally {
            discardStaged();
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        File file = stagedFile();
        if (file == null) {
            call.reject("Nothing staged");
            return;
        }
        String title = call.getString("title", "Share export");

        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/json");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // The target app may still be reading the file after the chooser
            // returns, so it is left in place and removed by the next stage().
            startActivityForResult(call, Intent.createChooser(send, title), "onShareResult");
        } catch (Exception e) {
            call.reject("Failed to prepare share", e);
        }
    }

    @ActivityCallback
    public void onShareResult(PluginCall call, ActivityResult result) {
        // The chooser reports success even when the user backs out, so there is
        // no reliable "cancelled" signal.
        call.resolve();
    }
}
