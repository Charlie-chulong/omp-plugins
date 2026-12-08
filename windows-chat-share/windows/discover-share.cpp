#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winrt/Windows.ApplicationModel.DataTransfer.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Foundation.Metadata.h>
#include <winrt/Windows.Storage.h>

#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace winrt;
using namespace Windows::ApplicationModel::DataTransfer;
using namespace Windows::Storage;

struct Snapshot {
    std::mutex mutex;
    std::condition_variable changed;
    std::map<hstring, bool> targets;
    bool completed = false;
    bool stopped = false;
};

bool equalId(std::wstring_view a, std::wstring_view b) {
    return !a.empty() && a.size() == b.size() &&
        CompareStringOrdinal(a.data(), static_cast<int>(a.size()), b.data(), static_cast<int>(b.size()), TRUE) == CSTR_EQUAL;
}

void enumerate(const DataPackageView& data, const char* mode, int32_t maximum, std::wstring_view expected) {
    TransferTargetDiscoveryOptions options(data);
    if (maximum > 0) options.MaxAppTargets(maximum);
    if (std::string_view(mode) == "exact") options.AllowedTargetAppIds(std::vector<hstring>{hstring(expected)});
    const auto watcher = TransferTarget::CreateWatcher(options);
    const auto snapshot = std::make_shared<Snapshot>();
    const auto record = [snapshot](const TransferTargetWatcher&, const TransferTargetChangedEventArgs& args) {
        const auto target = args.Target();
        const std::lock_guard lock(snapshot->mutex);
        if (!snapshot->completed) snapshot->targets.insert_or_assign(target.Id(), target.IsEnabled());
    };
    const auto added = watcher.Added(auto_revoke, record);
    const auto updated = watcher.Updated(auto_revoke, record);
    const auto removed = watcher.Removed(auto_revoke, [snapshot](const auto&, const auto& args) {
        const std::lock_guard lock(snapshot->mutex);
        if (!snapshot->completed) snapshot->targets.erase(args.Target().Id());
    });
    const auto completed = watcher.EnumerationCompleted(auto_revoke, [snapshot](const auto&, const auto&) {
        const std::lock_guard lock(snapshot->mutex);
        snapshot->completed = true;
        snapshot->changed.notify_one();
    });
    const auto stopped = watcher.Stopped(auto_revoke, [snapshot](const auto&, const auto&) {
        const std::lock_guard lock(snapshot->mutex);
        snapshot->stopped = true;
        snapshot->changed.notify_one();
    });
    watcher.Start();
    std::unique_lock lock(snapshot->mutex);
    snapshot->changed.wait_for(lock, std::chrono::seconds(15), [&] { return snapshot->completed || snapshot->stopped; });
    const auto success = snapshot->completed;
    const auto ended = snapshot->stopped;
    const auto count = snapshot->targets.size();
    bool found = false, enabled = false;
    const auto family = expected.substr(0, expected.find(L'!'));
    for (const auto& [id, available] : snapshot->targets) {
        if (equalId(id, expected) || equalId(id, family)) {
            found = true;
            enabled |= available;
        }
    }
    lock.unlock();
    if (!ended) watcher.Stop();
    if (!success) {
        if (ended) throw std::runtime_error("Windows stopped discovery before enumeration completed");
        throw std::runtime_error("Windows discovery did not complete in 15 seconds");
    }
    // Report counts and the exact OMP match only. No unrelated application IDs or titles.
    std::cout << "{\"mode\":\"" << mode << "\",\"maxAppTargets\":" << options.MaxAppTargets()
              << ",\"count\":" << count << ",\"ompFound\":" << std::boolalpha << found
              << ",\"ompEnabled\":" << enabled << "}\n";
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc < 2 || argc > 3) {
        std::cerr << "Usage: DiscoverShare.exe <synthetic.zip> [OMP application ID]\n";
        return 2;
    }
    try {
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        if (!winrt::Windows::Foundation::Metadata::ApiInformation::IsTypePresent(
                L"Windows.ApplicationModel.DataTransfer.TransferTargetWatcher")) {
            throw std::runtime_error("Windows TransferTargetWatcher is unavailable");
        }
        const auto file = StorageFile::GetFileFromPathAsync(argv[1]).get();
        const DataPackage package;
        package.Properties().Title(L"OMP synthetic ZIP discovery");
        package.RequestedOperation(DataPackageOperation::Copy);
        package.SetStorageItems(std::vector<IStorageItem>{file}, true);
        const auto view = package.GetView();
        if (!TransferTargetWatcher::IsSupported(view)) throw std::runtime_error("Windows does not support discovery for this ZIP payload");
        const std::wstring_view expected = argc == 3 ? argv[2] : L"";
        enumerate(view, "default", 0, expected);
        enumerate(view, "expanded", 20, expected);
        if (!expected.empty()) enumerate(view, "exact", 20, expected);
        return 0;
    } catch (const winrt::hresult_error& error) {
        std::cerr << "Windows discovery failed (0x" << std::hex << static_cast<uint32_t>(error.code().value)
                  << "): " << winrt::to_string(error.message()) << '\n';
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
    }
    return 1;
}
